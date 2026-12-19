import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AccountsStatusResponse,
  ConnectionState,
  Language,
  MusicPlatformId,
} from '../types';
import { getCopy } from '../lib/i18n';
import { ALL_PLATFORM_IDS, PLATFORM_META } from '../lib/presets';
import {
  getApiOrigin,
  getRemoteApiBase,
  isTauriDesktop,
  resetBackendOfflineCache,
  setRemoteApiBase,
  testRemoteApiBase,
} from '../lib/tauriBridge';
import { isTrustedOAuthOrigin, safeExternalUrl } from '../lib/utils';
import { PlatformMark } from './PlatformMark';

interface AccountsViewProps {
  lang: Language;
  statusData: AccountsStatusResponse | null;
  loading: boolean;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  onTogglePlatform: (platform: MusicPlatformId) => void;
  onRefresh: () => void;
  embedded?: boolean;
}

function getStatusColorClass(state: ConnectionState): string {
  switch (state) {
    case 'connected':
      return 'text-emerald-400';
    case 'auth_required':
      return 'text-amber-400';
    case 'error':
      return 'text-rose-400';
    default:
      return 'text-[var(--um-text-muted)]';
  }
}

export function AccountsView({
  lang,
  statusData,
  loading,
  enabledPlatforms,
  onTogglePlatform,
  onRefresh,
  embedded = false,
}: AccountsViewProps) {
  const t = getCopy(lang);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);
  const inDesktop = isTauriDesktop();
  const [serverUrlInput, setServerUrlInput] = useState<string>(() =>
    inDesktop ? getRemoteApiBase() : '',
  );
  const [serverCheckBusy, setServerCheckBusy] = useState(false);
  const [serverCheckResult, setServerCheckResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const handleSaveServerUrl = async () => {
    setServerCheckBusy(true);
    setServerCheckResult(null);
    const saved = setRemoteApiBase(serverUrlInput);
    setServerUrlInput(saved);
    const res = await testRemoteApiBase(saved);
    setServerCheckResult({ ok: res.ok, message: res.message });
    setServerCheckBusy(false);
    if (res.ok) {
      resetBackendOfflineCache();
      onRefresh();
    }
  };

  const handleRefreshClick = () => {
    resetBackendOfflineCache();
    onRefresh();
  };

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pairPollTimerRef = useRef<number | null>(null);
  const pairTimeoutRef = useRef<number | null>(null);
  const pairInFlightRef = useRef(false);
  const activePairIdRef = useRef<string | null>(null);

  const createPairId = (): string => {
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  };

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (pairPollTimerRef.current !== null) {
      window.clearInterval(pairPollTimerRef.current);
      pairPollTimerRef.current = null;
    }
    if (pairTimeoutRef.current !== null) {
      window.clearTimeout(pairTimeoutRef.current);
      pairTimeoutRef.current = null;
    }
    pairInFlightRef.current = false;
    activePairIdRef.current = null;
  };

  const resolveOAuthStartOrigin = (): string => {
    const candidate = (statusData?.oauthStartOrigin || '').trim();
    if (candidate) {
      try {
        const parsed = new URL(candidate);
        if (
          parsed.protocol === 'https:' ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1'
        ) {
          return parsed.origin;
        }
      } catch {
        // Fall through to default API origin
      }
    }
    return getApiOrigin();
  };

  const claimPairOnce = async (
    pairId: string,
  ): Promise<'resolved' | 'pending' | 'missing'> => {
    if (pairInFlightRef.current) return 'pending';
    pairInFlightRef.current = true;
    try {
      const resp = await fetch('/api/auth/claim-pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ pairId }),
      });
      if (!resp.ok) return 'pending';
      const data = (await resp.json()) as {
        ready?: boolean;
        ok?: boolean;
        error?: string;
        missing?: boolean;
      };
      if (activePairIdRef.current !== pairId) return 'resolved';
      if (data.ready === true && data.ok === true) {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setActionError(null);
        onRefresh();
        return 'resolved';
      }
      if (data.ready === true && data.ok === false) {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setActionError(
          String(
            data.error ||
              (lang === 'de'
                ? 'OAuth-Anmeldung fehlgeschlagen.'
                : 'OAuth sign-in failed.'),
          ),
        );
        return 'resolved';
      }
      return data.missing ? 'missing' : 'pending';
    } catch {
      return 'pending';
    } finally {
      pairInFlightRef.current = false;
    }
  };

  const startPairPolling = (pairId: string) => {
    activePairIdRef.current = pairId;
    if (pairPollTimerRef.current !== null) {
      window.clearInterval(pairPollTimerRef.current);
    }
    if (pairTimeoutRef.current !== null) {
      window.clearTimeout(pairTimeoutRef.current);
    }

    pairPollTimerRef.current = window.setInterval(() => {
      if (activePairIdRef.current !== pairId) return;
      void claimPairOnce(pairId);
    }, 1500);

    pairTimeoutRef.current = window.setTimeout(() => {
      if (activePairIdRef.current !== pairId) return;
      stopPolling();
      popupRef.current = null;
      setConnectingProvider(null);
      setActionError(
        lang === 'de'
          ? 'Die Anmeldung hat zu lange gedauert. Bitte versuche es erneut und prüfe, ob die Web-App aktuell veröffentlicht ist.'
          : 'Sign-in timed out. Please try again and ensure the web app is published.',
      );
    }, 120_000);
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        const claimCode =
          typeof event.data?.claimCode === 'string' ? event.data.claimCode : null;

        const finish = async () => {
          if (claimCode) {
            try {
              await fetch('/api/auth/claim-session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ claimCode }),
              });
            } catch {
              // Fallback to shared session cookie refresh
            }
          }
          setConnectingProvider(null);
          setActionError(null);
          onRefresh();
        };

        void finish();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingProvider(null);
        setActionError(String(event.data?.error || 'OAuth-Anmeldung fehlgeschlagen'));
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefresh]);

  const mapPlatformToOAuthId = (platform: MusicPlatformId): string | null => {
    if (platform === 'spotify') return 'spotify';
    if (platform === 'soundcloud') return 'soundcloud';
    if (platform === 'youtube-music') return 'youtube';
    if (platform === 'deezer') return 'deezer';
    if (platform === 'tidal') return 'tidal';
    return null;
  };

  const handleConnect = (platform: MusicPlatformId) => {
    const providerId = mapPlatformToOAuthId(platform);
    if (!providerId) return;

    stopPolling();
    setActionError(null);
    setConnectingProvider(platform);

    const pairId = createPairId();
    const oauthStartOrigin = resolveOAuthStartOrigin();

    if (isTauriDesktop()) {
      const startUrl = `${oauthStartOrigin}/api/auth/${providerId}/start?pair=${pairId}&desktop=1`;
      const tauriInternals = (
        window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;

      if (!tauriInternals || typeof tauriInternals.invoke !== 'function') {
        setConnectingProvider(null);
        setActionError(
          lang === 'de'
            ? 'Standard-Browser konnte nicht geöffnet werden. Bitte installiere die neueste Version (v1.0.5) der Desktop-App.'
            : 'Could not open the system browser. Please install the latest desktop app version (v1.0.5).',
        );
        return;
      }

      startPairPolling(pairId);
      void tauriInternals.invoke('open_external_url', { url: startUrl }).catch(() => {
        stopPolling();
        setConnectingProvider(null);
        setActionError(
          lang === 'de'
            ? 'Standard-Browser konnte nicht gestartet werden. Bitte aktualisiere auf Universal Music v1.0.5 und versuche es erneut.'
            : 'Could not launch the system browser. Please update to Universal Music v1.0.5 and try again.',
        );
      });
      return;
    }

    // Open popup synchronously pointing to the exact callback origin so the CSRF state
    // cookie lands in the same first-party cookie jar as /auth/callback.
    const opener = encodeURIComponent(window.location.origin);
    const startUrl = `${oauthStartOrigin}/api/auth/${providerId}/start?pair=${pairId}&opener=${opener}`;
    const popup = window.open(startUrl, 'um_oauth_popup', 'width=560,height=700');
    if (!popup) {
      setConnectingProvider(null);
      setActionError(t.accounts.popupBlocked);
      return;
    }

    popupRef.current = popup;
    startPairPolling(pairId);

    pollTimerRef.current = window.setInterval(() => {
      let isClosed = false;
      try {
        isClosed = Boolean(popup.closed);
      } catch {
        // Cross-origin COOP policies may block reading popup.closed; rely on pair polling.
        return;
      }
      if (!isClosed) return;
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      popupRef.current = null;

      void (async () => {
        const result = await claimPairOnce(pairId);
        if (result !== 'resolved' && activePairIdRef.current === pairId) {
          stopPolling();
          setConnectingProvider(null);
          onRefresh();
        }
      })();
    }, 600);
  };

  const handleDisconnect = async (platform: MusicPlatformId) => {
    const providerId = mapPlatformToOAuthId(platform);
    if (!providerId) return;
    setActionError(null);
    try {
      const resp = await fetch(`/api/auth/${providerId}/logout`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!resp.ok) {
        const data = (await resp.json()) as { error?: string };
        throw new Error(data.error || 'Abmeldung fehlgeschlagen');
      }
      onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Fehler beim Trennen');
    }
  };

  const adminUnlocked = Boolean(statusData?.adminUnlocked);
  const displayRedirectUri = statusData?.redirectUri || '';

  const handleCopyUri = async () => {
    if (!displayRedirectUri) return;
    try {
      await navigator.clipboard.writeText(displayRedirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // Clipboard API fallback ignored cleanly
    }
  };

  const selectablePlatforms = ALL_PLATFORM_IDS.filter((id) => id !== 'deezer');
  const activeCount = selectablePlatforms.filter((id) => enabledPlatforms[id]).length;

  return (
    <div className="space-y-6 pb-8">
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--um-text-secondary)]">
            {lang === 'de'
              ? 'Aktiviere Dienste für Suche & Feeds oder verbinde Konten über OAuth.'
              : 'Toggle services for search & feeds or link accounts via OAuth.'}{' '}
            <span className="font-mono-num text-[var(--um-text-muted)]">
              ({activeCount}/{selectablePlatforms.length})
            </span>
          </div>
          <button
            type="button"
            onClick={handleRefreshClick}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 um-accent-ring"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.accounts.refresh}</span>
          </button>
        </div>
      ) : (
        <section className="um-glass um-radius p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)]">
              Connected Platforms
            </h1>
            <p className="text-sm text-[var(--um-text-secondary)]">
              {lang === 'de'
                ? 'Wähle genau aus, welche Musikdienste in Suche, Empfehlungen und Playlists erscheinen sollen (AN/AUS), und verbinde deine Konten über offizielle OAuth-Verfahren.'
                : 'Choose which music services appear across search, recommendations, and playlists (ON/OFF), and connect accounts via official OAuth.'}
            </p>
            <div className="text-xs text-[var(--um-text-muted)] pt-1 font-mono-num">
              {activeCount} / {selectablePlatforms.length}{' '}
              {lang === 'de' ? 'Plattformen aktiv' : 'platforms active'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleRefreshClick}
            className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 self-start sm:self-end um-accent-ring"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.accounts.refresh}</span>
          </button>
        </section>
      )}

      {inDesktop && (
        <section className="um-glass um-radius p-5 space-y-3 border border-[var(--um-border-strong)]">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
              {lang === 'de' ? 'Backend-Server-URL (Desktop-App)' : 'Backend Server URL (Desktop App)'}
            </h2>
            <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
              {lang === 'de'
                ? 'Füge hier die echte veröffentlichte Web-App-URL aus dem Publish-Dialog ein (nicht die ais-pre- Vorschau-URL, falls diese 404 liefert), damit Spotify-, SoundCloud- und YouTube-Logins funktionieren.'
                : 'Paste the live published web app URL from the Publish dialog here so Spotify, SoundCloud, and YouTube logins connect properly.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="https://deine-app.run.app"
              className="flex-1 h-10 px-3 um-radius-sm bg-black/25 dark:bg-black/40 border border-[var(--um-border)] text-xs font-mono-num text-[var(--um-text-primary)] focus:outline-none focus:border-[var(--um-accent)]"
            />
            <button
              type="button"
              onClick={() => void handleSaveServerUrl()}
              disabled={serverCheckBusy}
              className="h-10 px-4 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 disabled:opacity-50 whitespace-nowrap shrink-0 um-accent-ring"
            >
              {serverCheckBusy
                ? lang === 'de'
                  ? 'Prüfe…'
                  : 'Checking…'
                : lang === 'de'
                  ? 'Speichern & Prüfen'
                  : 'Save & Test'}
            </button>
          </div>
          {serverCheckResult && (
            <p
              role="status"
              className={`text-xs ${serverCheckResult.ok ? 'text-emerald-400' : 'text-amber-300'}`}
            >
              {serverCheckResult.message}
            </p>
          )}
        </section>
      )}

      {actionError && (
        <div
          role="alert"
          className="um-glass um-radius p-4 text-sm text-rose-400 border border-rose-500/35"
        >
          {actionError}
        </div>
      )}

      {/* OAuth Callback URI info (visible only in verified Admin Mode) */}
      {adminUnlocked && displayRedirectUri && (
        <section className="um-glass um-radius p-5 space-y-2.5">
          <div className="text-xs font-medium text-[var(--um-text-secondary)]">
            {t.accounts.redirectLabel}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-0 font-mono-num text-xs px-3 py-2 um-radius-sm bg-black/25 dark:bg-black/40 border border-[var(--um-border)] text-[var(--um-text-primary)] truncate">
              {displayRedirectUri}
            </code>
            <button
              type="button"
              onClick={handleCopyUri}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 um-accent-ring"
            >
              {copiedUri ? (
                <Check className="w-3.5 h-3.5 um-accent-text" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedUri ? t.accounts.copied : t.accounts.copy}</span>
            </button>
          </div>
        </section>
      )}

      {/* Platform cards with ON/OFF toggles */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {ALL_PLATFORM_IDS.map((pid) => {
          const meta = PLATFORM_META[pid];
          const isWorkInProgress = pid === 'deezer';
          const info = statusData?.platforms?.[pid];
          const state: ConnectionState = info?.status ?? 'disconnected';
          const isEnabled = !isWorkInProgress && Boolean(enabledPlatforms[pid]);
          const isConnecting = connectingProvider === pid;
          const isOAuthPlatform = pid !== 'apple-music';
          const hasOAuthCreds =
            pid === 'youtube-music'
              ? Boolean(info?.oauthConfigured)
              : Boolean(info?.configured);
          const isUserOAuthConnected =
            !isWorkInProgress &&
            isOAuthPlatform &&
            state === 'connected' &&
            Boolean(info?.displayName) &&
            info?.displayName !== 'YouTube Data API v3' &&
            info?.displayName !== 'Deezer Katalogsuche';

          const safeProfile = safeExternalUrl(info?.profileUrl);
          const devInfo = adminUnlocked ? info?.developerInfo ?? null : null;
          const safeDev = safeExternalUrl(devInfo?.developerUrl);

          return (
            <div
              key={pid}
              className={`um-glass um-radius p-5 flex flex-col justify-between gap-5 transition-opacity ${
                isWorkInProgress ? 'opacity-70' : isEnabled ? 'opacity-100' : 'opacity-65'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <PlatformMark platform={pid} size={32} />
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-[var(--um-text-primary)] truncate">
                        {meta.label}
                      </h2>
                      {isWorkInProgress ? (
                        <div className="text-xs font-medium text-amber-400">
                          {lang === 'de' ? 'In Arbeit' : 'In Progress'}
                        </div>
                      ) : (
                        <div className={`text-xs font-medium ${getStatusColorClass(state)}`}>
                          {t.accounts.states[state]}
                          {info?.displayName && state === 'connected' && (
                            <span className="text-[var(--um-text-muted)] font-normal">
                              {' '}
                              · {info.displayName}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Individual ON / OFF Toggle (or In Progress lock for Deezer) */}
                  {isWorkInProgress ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm text-xs font-semibold border border-amber-500/35 bg-amber-500/10 text-amber-300 shrink-0">
                      <Wrench className="w-3 h-3" />
                      <span>{lang === 'de' ? 'In Arbeit' : 'In Progress'}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      onClick={() => onTogglePlatform(pid)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 um-radius-sm text-xs font-semibold border transition-colors shrink-0 um-accent-ring ${
                        isEnabled
                          ? 'um-accent-bg text-[#090b0f] border-transparent'
                          : 'bg-black/20 text-[var(--um-text-muted)] border-[var(--um-border-strong)] hover:text-[var(--um-text-primary)]'
                      }`}
                    >
                      <span>
                        {isEnabled
                          ? lang === 'de'
                            ? 'AN'
                            : 'ON'
                          : lang === 'de'
                            ? 'AUS'
                            : 'OFF'}
                      </span>
                    </button>
                  )}
                </div>

                <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
                  {isWorkInProgress
                    ? lang === 'de'
                      ? 'Die Deezer-Integration wird aktuell überarbeitet und steht bald wieder zur Verfügung.'
                      : 'Deezer integration is currently in progress and will be available soon.'
                    : info?.detail}
                </p>

                {devInfo && (
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono-num text-[var(--um-text-muted)] truncate">
                      {devInfo.envVars.join(' · ')}
                    </span>
                    {safeDev && (
                      <a
                        href={safeDev}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] whitespace-nowrap shrink-0"
                      >
                        <span>{t.accounts.openDeveloper}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--um-border)]">
                {isWorkInProgress ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-amber-400 font-medium">
                    <Wrench className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'de' ? 'Wird aktuell entwickelt' : 'Currently in development'}
                    </span>
                  </span>
                ) : pid === 'apple-music' ? (
                  <span className="text-xs text-emerald-400 font-medium">
                    {lang === 'de' ? 'Katalog sofort aktiv' : 'Catalog ready'}
                  </span>
                ) : isUserOAuthConnected ? (
                  <button
                    type="button"
                    onClick={() => handleDisconnect(pid)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-rose-400 hover:bg-rose-500/10 transition-colors um-accent-ring"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t.accounts.disconnect}</span>
                  </button>
                ) : pid === 'youtube-music' && state === 'connected' && !hasOAuthCreds ? (
                  <span className="text-xs text-emerald-400 font-medium">
                    {lang === 'de' ? 'API aktiv (Suche läuft)' : 'API ready (search active)'}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleConnect(pid)}
                    disabled={!hasOAuthCreds || isConnecting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all disabled:opacity-40 um-accent-ring"
                  >
                    {isConnecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isConnecting ? t.accounts.connecting : t.accounts.connect}
                    </span>
                  </button>
                )}

                {!isWorkInProgress && safeProfile && (
                  <a
                    href={safeProfile}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]"
                  >
                    <span>Profil</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
