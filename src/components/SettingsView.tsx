import type { User } from 'firebase/auth';
import {
  Download,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { PWAInstallState } from '../hooks/usePWAInstall';
import type {
  AccountsStatusResponse,
  AudioSettings,
  Language,
  MusicPlatformId,
} from '../types';
import { getCopy } from '../lib/i18n';
import { ALL_PLATFORM_IDS } from '../lib/presets';
import { AccountsView } from './AccountsView';
import { DesktopInstallerCard } from './PWAInstallButton';

export type SettingsTab = 'general' | 'platforms';

interface SettingsViewProps {
  lang: Language;
  audio: AudioSettings;
  activeTab: SettingsTab;
  statusData: AccountsStatusResponse | null;
  accountsLoading: boolean;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  authUser: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  isAdmin: boolean;
  adminModeEnabled: boolean;
  pwa: PWAInstallState;
  onTabChange: (tab: SettingsTab) => void;
  onLangChange: (lang: Language) => void;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onTogglePlatform: (platform: MusicPlatformId) => void;
  onRefreshAccounts: () => void;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onToggleAdminMode: () => void;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => boolean;
  onClearLibrary: () => void;
}

const REGIONS = [
  { code: 'DE', label: 'Deutschland (DE)' },
  { code: 'AT', label: 'Österreich (AT)' },
  { code: 'CH', label: 'Schweiz (CH)' },
  { code: 'US', label: 'United States (US)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
];

export function SettingsView({
  lang,
  audio,
  activeTab,
  statusData,
  accountsLoading,
  enabledPlatforms,
  authUser,
  authReady,
  authBusy,
  authError,
  isAdmin,
  adminModeEnabled,
  pwa,
  onTabChange,
  onLangChange,
  onAudioChange,
  onTogglePlatform,
  onRefreshAccounts,
  onGoogleSignIn,
  onGoogleSignOut,
  onToggleAdminMode,
  onExportBackup,
  onImportBackup,
  onClearLibrary,
}: SettingsViewProps) {
  const t = getCopy(lang);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const activePlatformIds = ALL_PLATFORM_IDS.filter(
    (id) => id !== 'deezer' && enabledPlatforms[id],
  );
  const connectedCount = statusData
    ? activePlatformIds.filter((id) => statusData.platforms[id]?.status === 'connected').length
    : activePlatformIds.filter((id) => id === 'apple-music').length;

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const ok = onImportBackup(text);
      setImportMsg(
        ok
          ? lang === 'de'
            ? 'Backup erfolgreich importiert.'
            : 'Backup imported successfully.'
          : lang === 'de'
            ? 'Ungültige Backup-Datei.'
            : 'Invalid backup file.',
      );
    } catch {
      setImportMsg(
        lang === 'de' ? 'Datei konnte nicht gelesen werden.' : 'Failed to read file.',
      );
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header + Segmented Tabs */}
      <section className="um-glass um-radius p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)]">
            {t.settings.title}
          </h1>
          <p className="text-sm text-[var(--um-text-secondary)]">
            {t.settings.subtitle}
          </p>
        </div>

        <div className="inline-flex items-center p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)] self-start sm:self-end">
          <button
            type="button"
            onClick={() => onTabChange('general')}
            className={`px-3.5 py-1.5 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              activeTab === 'general'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] shadow-sm'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            {t.settings.tabGeneral}
          </button>
          <button
            type="button"
            onClick={() => onTabChange('platforms')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              activeTab === 'platforms'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] shadow-sm'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{t.settings.tabPlatforms}</span>
            <span className="font-mono-num text-[10px] text-[var(--um-text-muted)]">
              {connectedCount}/{activePlatformIds.length}
            </span>
          </button>
        </div>
      </section>

      {activeTab === 'platforms' ? (
        <AccountsView
          lang={lang}
          statusData={statusData}
          loading={accountsLoading}
          enabledPlatforms={enabledPlatforms}
          onTogglePlatform={onTogglePlatform}
          onRefresh={onRefreshAccounts}
          embedded
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Language & Region */}
          <section className="um-glass um-radius p-6 space-y-5">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-[var(--um-text-primary)] block">
                {t.settings.language}
              </label>
              <div className="grid grid-cols-2 gap-2 p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)]">
                <button
                  type="button"
                  onClick={() => onLangChange('de')}
                  className={`py-2 text-xs font-medium um-radius-sm transition-colors ${
                    lang === 'de'
                      ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                      : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                  }`}
                >
                  Deutsch
                </button>
                <button
                  type="button"
                  onClick={() => onLangChange('en')}
                  className={`py-2 text-xs font-medium um-radius-sm transition-colors ${
                    lang === 'en'
                      ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                      : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-[var(--um-border)]">
              <label
                htmlFor="um-region"
                className="text-sm font-semibold text-[var(--um-text-primary)] block"
              >
                {t.settings.region}
              </label>
              <select
                id="um-region"
                value={audio.country}
                onChange={(e) => onAudioChange({ country: e.target.value })}
                className="w-full h-10 px-3 um-radius-sm bg-black/20 dark:bg-black/40 border border-[var(--um-border)] text-sm text-[var(--um-text-primary)] focus:outline-none focus:border-[var(--um-accent)]"
              >
                {REGIONS.map((r) => (
                  <option key={r.code} value={r.code} className="bg-[#11151d] text-zinc-100">
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Connected Platforms shortcut */}
            <div className="pt-3 border-t border-[var(--um-border)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--um-text-primary)]">
                  {t.settings.tabPlatforms}
                </div>
                <div className="text-xs text-[var(--um-text-muted)]">
                  {connectedCount}/{activePlatformIds.length}{' '}
                  {lang === 'de' ? 'verbunden' : 'connected'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onTabChange('platforms')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 um-accent-ring"
              >
                <Link2 className="w-3.5 h-3.5 um-accent-text" />
                <span>{lang === 'de' ? 'Verwalten' : 'Manage'}</span>
              </button>
            </div>
          </section>

          {/* Audio & Playback (including Boost+) */}
          <section className="um-glass um-radius p-6 space-y-5">
            <h2 className="text-sm font-semibold text-[var(--um-text-primary)] flex items-center gap-2">
              <Volume2 className="w-4 h-4 um-accent-text" />
              <span>{t.settings.audio}</span>
            </h2>

            {/* Boost+ Switch */}
            <div className="flex items-start justify-between gap-4 p-3.5 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)]">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--um-text-primary)]">
                  <Zap
                    className={`w-4 h-4 shrink-0 ${
                      audio.boostPlus ? 'um-accent-text' : 'text-[var(--um-text-muted)]'
                    }`}
                  />
                  <span>{t.settings.boostPlus}</span>
                </div>
                <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
                  {t.settings.boostPlusDesc}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(audio.boostPlus)}
                onClick={() => onAudioChange({ boostPlus: !audio.boostPlus })}
                className={`px-3.5 py-1.5 um-radius-sm text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
                  audio.boostPlus
                    ? 'um-accent-bg text-[#090b0f] border-transparent'
                    : 'border-[var(--um-border-strong)] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
                }`}
              >
                {audio.boostPlus
                  ? lang === 'de'
                    ? 'Aktiv'
                    : 'On'
                  : lang === 'de'
                    ? 'Aus'
                    : 'Off'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="text-xs text-[var(--um-text-secondary)]">
                {t.settings.autoPlay}
              </span>
              <button
                type="button"
                onClick={() => onAudioChange({ autoPlayNext: !audio.autoPlayNext })}
                className={`px-3 py-1.5 um-radius-sm text-xs font-medium border transition-colors whitespace-nowrap ${
                  audio.autoPlayNext
                    ? 'border-[var(--um-accent)] um-accent-text bg-[var(--um-panel-elevated)]'
                    : 'border-[var(--um-border)] text-[var(--um-text-muted)]'
                }`}
              >
                {audio.autoPlayNext ? 'An' : 'Aus'}
              </button>
            </div>

            <div className="space-y-2 pt-3 border-t border-[var(--um-border)]">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--um-text-secondary)]">{t.settings.volume}</span>
                <span className="font-mono-num text-[var(--um-text-primary)]">
                  {Math.round(audio.volume * 100)} %
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={audio.volume}
                onChange={(e) => onAudioChange({ volume: Number(e.target.value), muted: false })}
                className="um-slider w-full"
              />
            </div>
          </section>

          {/* Local Data & Backup */}
          <section className="um-glass um-radius p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
              {t.settings.data}
            </h2>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.settings.exportData}</span>
              </button>

              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{t.settings.importData}</span>
              </button>

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.settings.clearAllData}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClearLibrary();
                    setConfirmReset(false);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600"
                >
                  <span>Wirklich löschen</span>
                </button>
              )}
            </div>
            {importMsg && (
              <p className="text-xs text-[var(--um-text-secondary)]">{importMsg}</p>
            )}
            <div className="pt-3 border-t border-[var(--um-border)] flex items-start gap-2.5 text-xs text-[var(--um-text-muted)]">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 um-accent-text" />
              <span>{t.settings.privacyNote}</span>
            </div>
          </section>

          {/* Windows Desktop App, Setup.exe & Auto-Update */}
          <DesktopInstallerCard
            lang={lang}
            pwa={pwa}
            onOpenPlatforms={() => onTabChange('platforms')}
          />

          {/* Admin & Account Sign-in */}
          <section className="um-glass um-radius p-6 space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 um-accent-text shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
                  {t.settings.adminTitle}
                </h2>
              </div>
              {authUser && isAdmin && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 um-radius-sm text-[11px] font-semibold border ${
                    adminModeEnabled
                      ? 'um-accent-bg text-[#090b0f] border-transparent'
                      : 'border-[var(--um-border-strong)] text-emerald-400 bg-emerald-500/10'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>
                    {adminModeEnabled ? t.settings.adminActiveBadge : t.settings.adminReadyBadge}
                  </span>
                </span>
              )}
            </div>

            <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
              {t.settings.adminDesc}
            </p>

            {authError && (
              <div
                role="alert"
                className="p-3 um-radius-sm bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300"
              >
                {authError}
              </div>
            )}

            {!authReady ? (
              <div className="flex items-center gap-2 text-xs text-[var(--um-text-muted)] py-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{lang === 'de' ? 'Prüfe Anmeldestatus…' : 'Checking account status…'}</span>
              </div>
            ) : !authUser ? (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={authBusy}
                  className="inline-flex items-center gap-2 px-4 py-2.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all disabled:opacity-50 um-accent-ring"
                >
                  {authBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>{authBusy ? t.settings.adminSigningIn : t.settings.adminSignIn}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)]">
                  <div className="flex items-center gap-3 min-w-0">
                    {authUser.photoURL ? (
                      <img
                        src={authUser.photoURL}
                        alt={authUser.displayName || 'Account'}
                        className="w-9 h-9 rounded-full object-cover border border-[var(--um-border)] shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full um-accent-bg text-[#090b0f] flex items-center justify-center text-xs font-bold shrink-0">
                        {(authUser.displayName || authUser.email || 'U').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--um-text-primary)] truncate">
                        {authUser.displayName || authUser.email}
                      </div>
                      {authUser.email && (
                        <div className="text-[11px] text-[var(--um-text-muted)] truncate">
                          {authUser.email}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onGoogleSignOut}
                    disabled={authBusy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-secondary)] hover:text-rose-400 hover:bg-rose-500/10 transition-colors um-accent-ring"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t.settings.adminSignOut}</span>
                  </button>
                </div>

                {isAdmin ? (
                  <div className="flex flex-wrap items-center justify-between gap-4 p-3.5 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)]">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--um-text-primary)]">
                        {t.settings.adminToggle}
                      </div>
                      <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
                        {t.settings.adminToggleDesc}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {adminModeEnabled && (
                        <button
                          type="button"
                          onClick={() => onTabChange('platforms')}
                          className="px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface um-accent-ring"
                        >
                          {t.settings.tabPlatforms}
                        </button>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={adminModeEnabled}
                        disabled={authBusy}
                        onClick={onToggleAdminMode}
                        className={`px-3.5 py-1.5 um-radius-sm text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
                          adminModeEnabled
                            ? 'um-accent-bg text-[#090b0f] border-transparent'
                            : 'border-[var(--um-border-strong)] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
                        }`}
                      >
                        {adminModeEnabled
                          ? lang === 'de'
                            ? 'Aktiv'
                            : 'On'
                          : lang === 'de'
                            ? 'Aus'
                            : 'Off'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 p-3.5 um-radius-sm bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    <span>{t.settings.adminNoRights}</span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
