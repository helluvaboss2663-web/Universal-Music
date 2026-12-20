import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Monitor,
  RefreshCw,
  Share,
} from 'lucide-react';
import { useState } from 'react';
import type { Language } from '../types';
import type { PWAInstallState } from '../hooks/usePWAInstall';
import { getCopy } from '../lib/i18n';

interface PWAInstallBannerProps {
  lang: Language;
  pwa: PWAInstallState;
  onOpenSettings: () => void;
}

export function PWAInstallBanner({
  lang,
  pwa,
  onOpenSettings,
}: PWAInstallBannerProps) {
  const t = getCopy(lang);

  if (pwa.updateAvailable) {
    return (
      <div className="p-3 um-radius-sm border border-[var(--um-accent)]/45 bg-[var(--um-panel-elevated)] space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--um-text-primary)]">
          <RefreshCw className="w-3.5 h-3.5 um-accent-text shrink-0" />
          <span className="truncate">{t.desktop.updateReadyTitle}</span>
        </div>
        <p className="text-[11px] text-[var(--um-text-secondary)] leading-snug">
          {pwa.remoteVersion && pwa.remoteUpdateAvailable
            ? t.desktop.updateVersionReady(pwa.remoteVersion)
            : t.desktop.updateReadyDesc}
        </p>
        <button
          type="button"
          onClick={() => void pwa.applyUpdate()}
          disabled={pwa.installingUpdate}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all disabled:opacity-60 um-accent-ring"
        >
          {pwa.installingUpdate ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>
            {pwa.installingUpdate
              ? lang === 'de'
                ? 'Wird geladen…'
                : 'Downloading…'
              : t.desktop.updateNowBtn}
          </span>
        </button>
        {pwa.updateErrorMsg && (
          <p className="text-[11px] text-rose-300 leading-snug">{pwa.updateErrorMsg}</p>
        )}
        {pwa.updateStatusMsg && !pwa.updateErrorMsg && (
          <p className="text-[11px] text-emerald-300 leading-snug">{pwa.updateStatusMsg}</p>
        )}
      </div>
    );
  }

  if (pwa.canInstall) {
    return (
      <div className="p-3 um-radius-sm border border-[var(--um-border-strong)] bg-black/15 dark:bg-white/[0.04] space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--um-text-primary)]">
          <Monitor className="w-3.5 h-3.5 um-accent-text shrink-0" />
          <span className="truncate">{t.desktop.installBadgeTitle}</span>
        </div>
        <button
          type="button"
          onClick={() => void pwa.promptInstall()}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all um-accent-ring"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t.desktop.installBtn}</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpenSettings}
      className="w-full flex items-center justify-between gap-2 px-3 py-2 um-radius-sm border border-[var(--um-border)] text-xs text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface transition-colors um-accent-ring"
    >
      <span className="inline-flex items-center gap-2 truncate">
        <Download className="w-3.5 h-3.5 um-accent-text shrink-0" />
        <span className="truncate">
          {pwa.isInstalled ? t.desktop.installedShort : t.desktop.setupShort}
        </span>
      </span>
      <span className="font-mono-num text-[10px] text-[var(--um-text-muted)] shrink-0">
        v{pwa.appVersion}
      </span>
    </button>
  );
}

interface DesktopInstallerCardProps {
  lang: Language;
  pwa: PWAInstallState;
  onOpenPlatforms: () => void;
}

export function DesktopInstallerCard({
  lang,
  pwa,
  onOpenPlatforms,
}: DesktopInstallerCardProps) {
  const t = getCopy(lang);
  const [checkStatusMsg, setCheckStatusMsg] = useState<string | null>(null);

  const handleCheckUpdates = async () => {
    setCheckStatusMsg(null);
    const hasUpdate = await pwa.checkForUpdates();
    setCheckStatusMsg(hasUpdate ? t.desktop.updateFoundMsg : t.desktop.upToDateMsg);
  };

  return (
    <section className="um-glass um-radius p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Monitor className="w-5 h-5 um-accent-text shrink-0" />
          <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
            {t.settings.desktopTitle}
          </h2>
        </div>
        <span className="font-mono-num text-[11px] px-2 py-0.5 um-radius-sm border border-[var(--um-border)] text-[var(--um-text-secondary)]">
          v{pwa.appVersion}
        </span>
      </div>

      <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
        {t.settings.desktopDesc}
      </p>

      {/* Live Action Buttons: 1-Click Standalone Install + Update Detection */}
      <div className="flex flex-wrap items-center gap-2.5">
        {pwa.canInstall && (
          <button
            type="button"
            onClick={() => void pwa.promptInstall()}
            className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all um-accent-ring"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.desktop.installBtn}</span>
          </button>
        )}

        {pwa.isInstalled && (
          <div className="inline-flex items-center gap-1.5 px-3 py-2 um-radius-sm border border-emerald-500/35 bg-emerald-500/10 text-xs font-medium text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{t.desktop.installedBadge}</span>
          </div>
        )}

        {pwa.updateAvailable ? (
          <button
            type="button"
            onClick={() => void pwa.applyUpdate()}
            disabled={pwa.installingUpdate}
            className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all disabled:opacity-60 um-accent-ring"
          >
            {pwa.installingUpdate ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>
              {pwa.installingUpdate
                ? lang === 'de'
                  ? 'Update wird geladen…'
                  : 'Downloading update…'
                : t.desktop.updateNowBtn}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleCheckUpdates()}
            disabled={pwa.checkingUpdates}
            className="inline-flex items-center gap-2 px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface disabled:opacity-50 um-accent-ring"
          >
            {pwa.checkingUpdates ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 um-accent-text" />
            )}
            <span>
              {pwa.checkingUpdates ? t.desktop.checkingUpdates : t.desktop.checkUpdatesBtn}
            </span>
          </button>
        )}

        {pwa.desktopDownloadUrl && (
          <a
            href={pwa.desktopDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface um-accent-ring"
          >
            <Download className="w-3.5 h-3.5 um-accent-text" />
            <span>{t.desktop.downloadSetupExe}</span>
            <ExternalLink className="w-3 h-3 text-[var(--um-text-muted)]" />
          </a>
        )}
      </div>

      {pwa.updateErrorMsg && (
        <p className="text-xs text-rose-300 leading-relaxed" role="alert">
          {pwa.updateErrorMsg}
        </p>
      )}

      {!pwa.updateErrorMsg && (pwa.updateStatusMsg || checkStatusMsg) && (
        <p className="text-xs text-[var(--um-text-secondary)]" role="status">
          {pwa.updateStatusMsg || checkStatusMsg}
        </p>
      )}

      {pwa.isIOS && !pwa.isInstalled && !pwa.canInstall && (
        <div className="flex items-start gap-2 p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)] text-xs text-[var(--um-text-secondary)]">
          <Share className="w-4 h-4 shrink-0 mt-0.5 um-accent-text" />
          <span>{t.desktop.iosHint}</span>
        </div>
      )}

      <ol className="space-y-1.5 text-xs text-[var(--um-text-primary)] list-decimal list-inside">
        {t.settings.desktopSteps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>

      <div className="pt-2 border-t border-[var(--um-border)] flex items-center justify-between gap-3">
        <code className="font-mono-num text-[11px] text-[var(--um-text-muted)] truncate">
          .github/workflows/build-windows.yml · src-tauri/
        </code>
        <button
          type="button"
          onClick={onOpenPlatforms}
          className="text-xs font-medium text-[var(--um-accent)] hover:underline whitespace-nowrap shrink-0"
        >
          {t.nav.accounts}
        </button>
      </div>
    </section>
  );
}
