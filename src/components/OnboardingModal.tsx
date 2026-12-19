import { ArrowRight, Check, Disc3, Link2, ShieldCheck } from 'lucide-react';
import type { AccountsStatusResponse, Language, MusicPlatformId } from '../types';
import { ALL_PLATFORM_IDS, PLATFORM_META } from '../lib/presets';
import { PlatformMark } from './PlatformMark';

interface OnboardingModalProps {
  lang: Language;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  accountsStatus: AccountsStatusResponse | null;
  onTogglePlatform: (platform: MusicPlatformId) => void;
  onOpenAccounts: () => void;
  onFinish: () => void;
}

export function OnboardingModal({
  lang,
  enabledPlatforms,
  accountsStatus,
  onTogglePlatform,
  onOpenAccounts,
  onFinish,
}: OnboardingModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="um-onboarding-title"
    >
      <div className="w-full max-w-2xl um-glass-strong um-radius p-6 sm:p-8 shadow-2xl space-y-6 border border-[var(--um-border-strong)] max-h-[90vh] overflow-y-auto um-scroll">
        {/* Header */}
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl um-accent-bg text-[#090b0f] flex items-center justify-center shrink-0">
            <Disc3 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1
              id="um-onboarding-title"
              className="text-2xl font-bold tracking-tight text-[var(--um-text-primary)]"
            >
              {lang === 'de' ? 'Willkommen bei Universal Music' : 'Welcome to Universal Music'}
            </h1>
            <p className="text-sm text-[var(--um-text-secondary)]">
              {lang === 'de'
                ? 'Wähle aus, welche Musikplattformen du nutzen möchtest. Deaktivierte Dienste werden nirgends angezeigt.'
                : 'Choose which music platforms you want to use. Disabled services will not appear anywhere in the app.'}
            </p>
          </div>
        </div>

        {/* Platform Toggle Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ALL_PLATFORM_IDS.map((pid) => {
            const meta = PLATFORM_META[pid];
            const isWorkInProgress = pid === 'deezer';
            const isEnabled = !isWorkInProgress && Boolean(enabledPlatforms[pid]);
            const status = accountsStatus?.platforms?.[pid]?.status;
            const isReadyNow =
              !isWorkInProgress && (status === 'connected' || pid === 'apple-music');

            return (
              <button
                key={pid}
                type="button"
                role="switch"
                aria-checked={isEnabled}
                disabled={isWorkInProgress}
                onClick={() => !isWorkInProgress && onTogglePlatform(pid)}
                className={`p-3.5 um-radius-sm border flex items-center justify-between gap-3 text-left transition-colors um-accent-ring ${
                  isWorkInProgress
                    ? 'border-[var(--um-border)] bg-black/10 opacity-55 cursor-not-allowed'
                    : isEnabled
                      ? 'border-[var(--um-accent)]/70 bg-[var(--um-panel-elevated)]'
                      : 'border-[var(--um-border)] bg-black/15 opacity-60 hover:opacity-90'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <PlatformMark platform={pid} size={26} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--um-text-primary)] truncate">
                      {meta.label}
                    </div>
                    <div
                      className={`text-[11px] truncate ${
                        isWorkInProgress ? 'text-amber-400 font-medium' : 'text-[var(--um-text-muted)]'
                      }`}
                    >
                      {isWorkInProgress
                        ? lang === 'de'
                          ? 'In Arbeit'
                          : 'In Progress'
                        : isReadyNow
                          ? lang === 'de'
                            ? 'Sofort suchbar'
                            : 'Ready to search'
                          : lang === 'de'
                            ? 'OAuth / Embed-Player'
                            : 'OAuth / Embed Player'}
                    </div>
                  </div>
                </div>
                {isWorkInProgress ? (
                  <span className="text-[10px] font-semibold text-amber-400 shrink-0">
                    {lang === 'de' ? 'Bald' : 'Soon'}
                  </span>
                ) : (
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                      isEnabled
                        ? 'um-accent-bg border-transparent text-[#090b0f]'
                        : 'border-[var(--um-border-strong)]'
                    }`}
                  >
                    {isEnabled && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Security Note */}
        <div className="flex items-start gap-2.5 text-xs text-[var(--um-text-muted)] pt-1">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 um-accent-text" />
          <span>
            {lang === 'de'
              ? 'Alle Anmeldungen nutzen offizielle OAuth-Verfahren. Zugangsdaten bleiben ausschließlich auf dem Server geschützt.'
              : 'All sign-ins use official OAuth flows. Credentials remain strictly protected on the server.'}
          </span>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-[var(--um-border)]">
          <button
            type="button"
            onClick={onOpenAccounts}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface"
          >
            <Link2 className="w-4 h-4" />
            <span>
              {lang === 'de' ? 'Jetzt Konten verbinden' : 'Connect accounts now'}
            </span>
          </button>

          <button
            type="button"
            onClick={onFinish}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 um-radius-sm um-accent-bg text-[#090b0f] text-sm font-semibold hover:brightness-110 transition-all"
          >
            <span>{lang === 'de' ? 'Weiter zur Musik' : 'Continue to Music'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
