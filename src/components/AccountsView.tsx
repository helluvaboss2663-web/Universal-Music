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
import { getApiOrigin, isTauriDesktop } from '../lib/tauriBridge';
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

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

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

    setActionError(null);
    setConnectingProvider(platform);

    // Open popup synchronously pointing to our live backend /start route so the CSRF
    // state cookie is created in the exact same first-party popup jar as /auth/callback.
    const startUrl = `${getApiOrigin()}/api/auth/${providerId}/start`;
    const popup = window.open(startUrl, 'um_oauth_popup', 'width=560,height=700');
    if (!popup) {
      setConnectingProvider(null);
      setActionError(
        isTauriDesktop()
          ? lang === 'de'
            ? 'Anmeldefenster wurde in der Desktop-App blockiert. Bitte verbinde dich einmal im Browser oder prüfe, ob die Web-App veröffentlicht wurde.'
            : 'Sign-in popup was blocked in the desktop app. Please connect via browser or ensure the web app is published.'
          : t.accounts.popupBlocked,
      );
      return;
    }

    popupRef.current = popup;
    stopPolling();
    pollTimerRef.current = window.setInterval(() => {
      if (!popup.closed) return;
      stopPolling();
      popupRef.current = null;
      setConnectingProvider(null);
      onRefresh();
    }, 500);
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
            onClick={onRefresh}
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
            onClick={onRefresh}
            className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 self-start sm:self-end um-accent-ring"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.accounts.refresh}</span>
          </button>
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
