import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  downloadAndRunDesktopUpdate,
  getDesktopAutoUpdateEnabled,
  isTauriDesktop,
  resetBackendOfflineCache,
  setDesktopAutoUpdateEnabled,
} from '../lib/tauriBridge';

declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD_ID__: string | undefined;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface VersionApiPayload {
  version?: string;
  buildId?: string | null;
  configVersion?: string | null;
  appConfig?: Record<string, unknown> | null;
  downloadUrl?: string | null;
  desktopReleaseKey?: string | null;
  releaseNotes?: string | null;
  checkedAt?: string;
}

const APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '1.0.0';

const APP_BUILD_ID =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : '';

const AUTO_UPDATE_STORAGE_KEY = 'um_auto_bg_update';
const APPLIED_CONFIG_VERSION_KEY = 'um_applied_config_version';
const APPLIED_CONFIG_DATA_KEY = 'um_applied_remote_config';
const AUTO_RELOAD_SESSION_KEY = 'um_auto_reload_build';

function readStoredAutoUpdate(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_UPDATE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Default true
  }
  return true;
}

function parseVersionTuple(raw: string): [number, number, number] {
  const cleaned = raw.trim().replace(/^v/i, '');
  const parts = cleaned.split(/[.\-+]/);
  const major = Number.parseInt(parts[0] || '0', 10) || 0;
  const minor = Number.parseInt(parts[1] || '0', 10) || 0;
  const patch = Number.parseInt(parts[2] || '0', 10) || 0;
  return [major, minor, patch];
}

function isNewerSemver(remote: string, current: string): boolean {
  const a = parseVersionTuple(remote);
  const b = parseVersionTuple(current);
  if (a[0] !== b[0]) return a[0] > b[0];
  if (a[1] !== b[1]) return a[1] > b[1];
  return a[2] > b[2];
}

export interface PWAInstallState {
  appVersion: string;
  appBuildId: string;
  configVersion: string | null;
  autoUpdateEnabled: boolean;
  setAutoUpdateEnabled: (enabled: boolean) => void;
  isDesktopApp: boolean;
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  needRefresh: boolean;
  remoteUpdateAvailable: boolean;
  sameVersionUpdateAvailable: boolean;
  updateAvailable: boolean;
  remoteVersion: string | null;
  desktopDownloadUrl: string | null;
  desktopReleaseKey: string | null;
  releaseNotes: string | null;
  checkingUpdates: boolean;
  installingUpdate: boolean;
  updateStatusMsg: string | null;
  updateErrorMsg: string | null;
  lastCheckedAt: string | null;
  promptInstall: () => Promise<boolean>;
  checkForUpdates: () => Promise<boolean>;
  applyUpdate: () => Promise<void>;
}

export function usePWAInstall(): PWAInstallState {
  const isDesktopApp = isTauriDesktop();
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const standaloneMatch = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
    return standaloneMatch || iosStandalone || isTauriDesktop();
  });

  const [isIOS] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    return (
      /iPad|iPhone|iPod/.test(navigator.userAgent) &&
      !(window as unknown as { MSStream?: unknown }).MSStream
    );
  });

  const [needRefresh, setNeedRefresh] = useState(false);
  const [remoteUpdateAvailable, setRemoteUpdateAvailable] = useState(false);
  const [sameVersionUpdateAvailable, setSameVersionUpdateAvailable] = useState(false);
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [configVersion, setConfigVersion] = useState<string | null>(() => {
    try {
      return localStorage.getItem(APPLIED_CONFIG_VERSION_KEY);
    } catch {
      return null;
    }
  });
  const [autoUpdateEnabled, setAutoUpdateEnabledState] = useState<boolean>(readStoredAutoUpdate);
  const [desktopDownloadUrl, setDesktopDownloadUrl] = useState<string | null>(null);
  const [desktopReleaseKey, setDesktopReleaseKey] = useState<string | null>(null);
  const [releaseNotes, setReleaseNotes] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [updateErrorMsg, setUpdateErrorMsg] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const swUpdateFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const autoUpdateEnabledRef = useRef(autoUpdateEnabled);
  autoUpdateEnabledRef.current = autoUpdateEnabled;

  // Sync auto-update preference with Tauri backend on desktop startup
  useEffect(() => {
    if (!isDesktopApp) return;
    void getDesktopAutoUpdateEnabled().then((remotePref) => {
      if (typeof remotePref === 'boolean') {
        setAutoUpdateEnabledState(remotePref);
        try {
          localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, remotePref ? '1' : '0');
        } catch {
          // Ignore storage error
        }
      }
    });
  }, [isDesktopApp]);

  const setAutoUpdateEnabled = useCallback(
    (enabled: boolean) => {
      setAutoUpdateEnabledState(enabled);
      try {
        localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, enabled ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      if (isDesktopApp) {
        void setDesktopAutoUpdateEnabled(enabled);
      }
    },
    [isDesktopApp],
  );

  const triggerSilentWebReload = useCallback(async (targetKey: string) => {
    if (isTauriDesktop() || !autoUpdateEnabledRef.current) return;
    try {
      if (sessionStorage.getItem(AUTO_RELOAD_SESSION_KEY) === targetKey) {
        return; // Prevent reload loops for the exact same build
      }
      sessionStorage.setItem(AUTO_RELOAD_SESSION_KEY, targetKey);
    } catch {
      return;
    }

    try {
      if (swUpdateFnRef.current) {
        await swUpdateFnRef.current(true);
        return;
      }
      await swRegistrationRef.current?.update();
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      window.location.reload();
    } catch {
      // Non-fatal
    }
  }, []);

  const fetchServerVersion = useCallback(async (): Promise<{
    newer: boolean;
    sameVersionHotfix: boolean;
    downloadUrl: string | null;
    version: string | null;
    releaseKey: string | null;
  }> => {
    try {
      const resp = await fetch(`/api/app/version?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) {
        return {
          newer: false,
          sameVersionHotfix: false,
          downloadUrl: null,
          version: null,
          releaseKey: null,
        };
      }
      const data = (await resp.json()) as VersionApiPayload;
      setLastCheckedAt(new Date().toISOString());

      const nextDownloadUrl = data.downloadUrl?.trim() || null;
      const nextReleaseKey = data.desktopReleaseKey?.trim() || null;
      setDesktopDownloadUrl(nextDownloadUrl);
      setDesktopReleaseKey(nextReleaseKey);
      if (data.releaseNotes) {
        setReleaseNotes(data.releaseNotes);
      }

      // Silently apply updated remote app settings/config without touching personal user prefs
      if (data.configVersion && data.appConfig) {
        try {
          const prevCfgVer = localStorage.getItem(APPLIED_CONFIG_VERSION_KEY);
          if (prevCfgVer !== data.configVersion) {
            localStorage.setItem(APPLIED_CONFIG_VERSION_KEY, data.configVersion);
            localStorage.setItem(APPLIED_CONFIG_DATA_KEY, JSON.stringify(data.appConfig));
            setConfigVersion(data.configVersion);
          }
        } catch {
          // Ignore storage error
        }
      }

      const remoteVer = data.version?.trim() || null;
      let newer = false;
      let sameVersionHotfix = false;

      if (remoteVer) {
        setRemoteVersion(remoteVer);
        newer = isNewerSemver(remoteVer, APP_VERSION);
        setRemoteUpdateAvailable(newer);

        const sameSemver =
          !newer &&
          parseVersionTuple(remoteVer).join('.') === parseVersionTuple(APP_VERSION).join('.');
        const remoteBuildId = data.buildId?.trim() || '';
        if (sameSemver && APP_BUILD_ID && remoteBuildId && remoteBuildId !== APP_BUILD_ID) {
          sameVersionHotfix = true;
        }
        setSameVersionUpdateAvailable(sameVersionHotfix);

        // On Web / PWA, silently apply updates or same-version hotfixes on startup
        if (
          !isTauriDesktop() &&
          autoUpdateEnabledRef.current &&
          (newer || sameVersionHotfix) &&
          remoteBuildId
        ) {
          const reloadKey = `${remoteVer}:${remoteBuildId}`;
          setUpdateStatusMsg('Aktualisiere automatisch im Hintergrund…');
          void triggerSilentWebReload(reloadKey);
        }
      }

      return {
        newer,
        sameVersionHotfix,
        downloadUrl: nextDownloadUrl,
        version: remoteVer,
        releaseKey: nextReleaseKey,
      };
    } catch {
      return {
        newer: false,
        sameVersionHotfix: false,
        downloadUrl: null,
        version: null,
        releaseKey: null,
      };
    }
  }, [triggerSilentWebReload]);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallEvent(null);
    };

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) setIsInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    mediaQuery?.addEventListener?.('change', onDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      mediaQuery?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      isTauriDesktop()
    ) {
      void fetchServerVersion();
      return;
    }

    let checkIntervalId: number | null = null;
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
        if (autoUpdateEnabledRef.current) {
          void triggerSilentWebReload(`sw:${APP_VERSION}:${APP_BUILD_ID}`);
        }
      },
      onRegisteredSW(_swUrl, registration) {
        swRegistrationRef.current = registration ?? null;
        if (registration) {
          void registration.update();
          checkIntervalId = window.setInterval(() => {
            void registration.update();
            void fetchServerVersion();
          }, 5 * 60 * 1000);
        }
      },
    });
    swUpdateFnRef.current = updateSW;

    void fetchServerVersion();

    const onFocus = () => {
      void swRegistrationRef.current?.update();
      void fetchServerVersion();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      window.removeEventListener('focus', onFocus);
      if (checkIntervalId !== null) {
        window.clearInterval(checkIntervalId);
      }
    };
  }, [fetchServerVersion, triggerSilentWebReload]);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (!installEvent) return false;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setInstallEvent(null);
      return true;
    }
    return false;
  }, [installEvent]);

  const checkForUpdates = useCallback(async (): Promise<boolean> => {
    setCheckingUpdates(true);
    setUpdateErrorMsg(null);
    setUpdateStatusMsg(null);
    try {
      resetBackendOfflineCache();
      await swRegistrationRef.current?.update();
      const result = await fetchServerVersion();
      if (result.newer && isDesktopApp && !result.downloadUrl) {
        setUpdateErrorMsg(
          `Neue Version v${result.version ?? ''} erkannt, aber auf dem Server ist noch kein Setup.exe-Link hinterlegt (GITHUB_REPOSITORY / DESKTOP_SETUP_URL fehlt).`,
        );
      } else if (result.sameVersionHotfix && !isDesktopApp) {
        setUpdateStatusMsg('Kleine Aktualisierung gefunden – wird im Hintergrund angewendet.');
      }
      return result.newer || result.sameVersionHotfix || needRefresh;
    } finally {
      setCheckingUpdates(false);
    }
  }, [fetchServerVersion, isDesktopApp, needRefresh]);

  const applyUpdate = useCallback(async (): Promise<void> => {
    setInstallingUpdate(true);
    setUpdateErrorMsg(null);
    setUpdateStatusMsg(null);

    try {
      if (isTauriDesktop()) {
        resetBackendOfflineCache();
        let targetUrl = desktopDownloadUrl;
        let targetReleaseKey = desktopReleaseKey;
        if (!targetUrl || !targetReleaseKey) {
          const latest = await fetchServerVersion();
          targetUrl = targetUrl || latest.downloadUrl;
          targetReleaseKey = targetReleaseKey || latest.releaseKey;
        }
        if (!targetUrl) {
          setUpdateErrorMsg(
            'Kein Setup.exe-Download hinterlegt. Bitte GITHUB_REPOSITORY (z. B. user/repo) oder DESKTOP_SETUP_URL auf dem Server setzen.',
          );
          return;
        }
        setUpdateStatusMsg('Lade neues Windows-Setup herunter…');
        const outcome = await downloadAndRunDesktopUpdate(targetUrl, {
          releaseKey: targetReleaseKey,
          silent: false,
        });
        setUpdateStatusMsg(outcome.message);
        return;
      }

      // Browser / PWA update path
      if (swUpdateFnRef.current && needRefresh) {
        setUpdateStatusMsg('Installiere neue App-Version…');
        await swUpdateFnRef.current(true);
        return;
      }

      setUpdateStatusMsg('Aktualisiere App-Cache und lade neu…');
      await swRegistrationRef.current?.update();
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update()));
      }
      window.location.reload();
    } catch (err) {
      setUpdateErrorMsg(
        err instanceof Error
          ? err.message
          : 'Update konnte nicht gestartet werden.',
      );
    } finally {
      setInstallingUpdate(false);
    }
  }, [desktopDownloadUrl, desktopReleaseKey, fetchServerVersion, needRefresh]);

  const updateAvailable = needRefresh || remoteUpdateAvailable || sameVersionUpdateAvailable;

  return {
    appVersion: APP_VERSION,
    appBuildId: APP_BUILD_ID,
    configVersion,
    autoUpdateEnabled,
    setAutoUpdateEnabled,
    isDesktopApp,
    canInstall: Boolean(installEvent) && !isInstalled,
    isInstalled,
    isIOS,
    needRefresh,
    remoteUpdateAvailable,
    sameVersionUpdateAvailable,
    updateAvailable,
    remoteVersion,
    desktopDownloadUrl,
    desktopReleaseKey,
    releaseNotes,
    checkingUpdates,
    installingUpdate,
    updateStatusMsg,
    updateErrorMsg,
    lastCheckedAt,
    promptInstall,
    checkForUpdates,
    applyUpdate,
  };
}
