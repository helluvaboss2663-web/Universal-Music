import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

declare const __APP_VERSION__: string | undefined;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface VersionApiPayload {
  version?: string;
  downloadUrl?: string | null;
  releaseNotes?: string | null;
  checkedAt?: string;
}

const APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '1.0.0';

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
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  needRefresh: boolean;
  remoteUpdateAvailable: boolean;
  updateAvailable: boolean;
  remoteVersion: string | null;
  desktopDownloadUrl: string | null;
  releaseNotes: string | null;
  checkingUpdates: boolean;
  lastCheckedAt: string | null;
  promptInstall: () => Promise<boolean>;
  checkForUpdates: () => Promise<boolean>;
  applyUpdate: () => Promise<void>;
}

export function usePWAInstall(): PWAInstallState {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const standaloneMatch = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
    return standaloneMatch || iosStandalone;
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
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null);
  const [desktopDownloadUrl, setDesktopDownloadUrl] = useState<string | null>(null);
  const [releaseNotes, setReleaseNotes] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const swUpdateFnRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);

  const fetchServerVersion = useCallback(async (): Promise<boolean> => {
    try {
      const resp = await fetch('/api/app/version', { cache: 'no-store' });
      if (!resp.ok) return false;
      const data = (await resp.json()) as VersionApiPayload;
      setLastCheckedAt(new Date().toISOString());
      if (data.downloadUrl) {
        setDesktopDownloadUrl(data.downloadUrl);
      }
      if (data.releaseNotes) {
        setReleaseNotes(data.releaseNotes);
      }
      if (data.version) {
        setRemoteVersion(data.version);
        const newer = isNewerSemver(data.version, APP_VERSION);
        setRemoteUpdateAvailable(newer);
        return newer;
      }
    } catch {
      // Ignore offline/network check errors
    }
    return false;
  }, []);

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
      '__TAURI_INTERNALS__' in window ||
      window.location.hostname === 'tauri.localhost'
    ) {
      void fetchServerVersion();
      return;
    }

    let checkIntervalId: number | null = null;
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        swRegistrationRef.current = registration ?? null;
        if (registration) {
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
  }, [fetchServerVersion]);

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
    try {
      await swRegistrationRef.current?.update();
      const foundNewer = await fetchServerVersion();
      return foundNewer || needRefresh;
    } finally {
      setCheckingUpdates(false);
    }
  }, [fetchServerVersion, needRefresh]);

  const applyUpdate = useCallback(async (): Promise<void> => {
    if (swUpdateFnRef.current) {
      await swUpdateFnRef.current(true);
    }
    window.location.reload();
  }, []);

  const updateAvailable = needRefresh || remoteUpdateAvailable;

  return {
    appVersion: APP_VERSION,
    canInstall: Boolean(installEvent) && !isInstalled,
    isInstalled,
    isIOS,
    needRefresh,
    remoteUpdateAvailable,
    updateAvailable,
    remoteVersion,
    desktopDownloadUrl,
    releaseNotes,
    checkingUpdates,
    lastCheckedAt,
    promptInstall,
    checkForUpdates,
    applyUpdate,
  };
}
