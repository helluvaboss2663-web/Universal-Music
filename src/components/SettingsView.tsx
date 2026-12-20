import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { PWAInstallState } from '../hooks/usePWAInstall';
import type {
  AccountsStatusResponse,
  AudioQuality,
  AudioSettings,
  Language,
  MusicPlatformId,
} from '../types';
import { AUDIO_QUALITY_OPTIONS } from '../lib/audioEngine';
import { getCopy } from '../lib/i18n';
import { ALL_PLATFORM_IDS } from '../lib/presets';
import { AccountsView } from './AccountsView';
import { EqualizerTab } from './EqualizerTab';
import { DesktopInstallerCard } from './PWAInstallButton';
import { PlatformMark } from './PlatformMark';

export type SettingsTab = 'general' | 'equalizer' | 'platforms';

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
  authNotice: string | null;
  cloudSyncing: boolean;
  isAdmin: boolean;
  adminModeEnabled: boolean;
  pwa: PWAInstallState;
  onTabChange: (tab: SettingsTab) => void;
  onLangChange: (lang: Language) => void;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
  onTogglePlatform: (platform: MusicPlatformId) => void;
  onRefreshAccounts: () => void;
  onGoogleSignIn: () => void;
  onEmailSignIn: (email: string, password: string) => void;
  onEmailRegister: (email: string, password: string, displayName: string) => void;
  onPasswordReset: (email: string) => void;
  onResendVerification: () => void;
  onRefreshVerification: () => void;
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
  authNotice,
  cloudSyncing,
  isAdmin,
  adminModeEnabled,
  pwa,
  onTabChange,
  onLangChange,
  onAudioChange,
  onTogglePlatform,
  onRefreshAccounts,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailRegister,
  onPasswordReset,
  onResendVerification,
  onRefreshVerification,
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
  const [emailMode, setEmailMode] = useState<'login' | 'register'>('login');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  const handleCopyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const spotifyStatus = statusData?.platforms?.spotify?.status === 'connected';
  const soundcloudStatus = statusData?.platforms?.soundcloud?.status === 'connected';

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
            onClick={() => onTabChange('equalizer')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              activeTab === 'equalizer'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] shadow-sm'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Equalizer</span>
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
      ) : activeTab === 'equalizer' ? (
        <EqualizerTab lang={lang} audio={audio} onAudioChange={onAudioChange} />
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

          {/* Audio & Playback */}
          <section className="um-glass um-radius p-6 space-y-5">
            <h2 className="text-sm font-semibold text-[var(--um-text-primary)] flex items-center gap-2">
              <Volume2 className="w-4 h-4 um-accent-text" />
              <span>{t.settings.audio}</span>
            </h2>

            {/* Audio Quality Selector */}
            <div className="space-y-2">
              <label
                htmlFor="um-audio-quality"
                className="text-xs font-medium text-[var(--um-text-secondary)] block"
              >
                {lang === 'de' ? 'Streaming-Qualität' : 'Streaming Quality'}
              </label>
              <select
                id="um-audio-quality"
                value={audio.audioQuality || 'high'}
                onChange={(e) =>
                  onAudioChange({ audioQuality: e.target.value as AudioQuality })
                }
                className="w-full h-10 px-3 um-radius-sm bg-black/20 dark:bg-black/40 border border-[var(--um-border)] text-sm text-[var(--um-text-primary)] focus:outline-none focus:border-[var(--um-accent)]"
              >
                {AUDIO_QUALITY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-[#11151d] text-zinc-100">
                    {`${lang === 'de' ? opt.labelDe : opt.labelEn} (${opt.bitrateLabel})`}
                  </option>
                ))}
              </select>
            </div>

            {/* Shortcut to Equalizer & Boost+ */}
            <div className="flex items-center justify-between gap-3 p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--um-text-primary)]">
                  Equalizer &amp; Boost+
                </div>
                <div className="text-[11px] text-[var(--um-text-muted)]">
                  {audio.boostPlus
                    ? lang === 'de'
                      ? 'Boost+ aktiv (nur Lautstärke)'
                      : 'Boost+ active (loudness only)'
                    : audio.eqEnabled
                      ? lang === 'de'
                        ? 'Equalizer aktiv'
                        : 'Equalizer active'
                      : lang === 'de'
                        ? 'Klangregler & reine Lautstärke-Verstärkung'
                        : 'Tone sliders & pure volume boost'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onTabChange('equalizer')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 um-accent-ring"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 um-accent-text" />
                <span>{lang === 'de' ? 'Öffnen' : 'Open'}</span>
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

          {/* Account Sign-In (Email, Google, Spotify, SoundCloud, Apple Music) + User ID & Admin */}
          <section className="um-glass um-radius p-6 space-y-5 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 um-accent-text shrink-0" />
                <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
                  {lang === 'de'
                    ? 'Konto, Anmeldung & Cloud-Sync'
                    : 'Account, Sign-In & Cloud Sync'}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {authUser && cloudSyncing && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--um-text-muted)]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{lang === 'de' ? 'Synchronisiere…' : 'Syncing…'}</span>
                  </span>
                )}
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
            </div>

            <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
              {lang === 'de'
                ? 'Melde dich mit E-Mail, Google oder verbinde Spotify, SoundCloud und Apple Music. Jedes Konto erhält eine eigene eindeutige User-ID, unter der deine Likes, Favoriten, zuletzt gehörten Songs, Play-/Skip-Verhalten, Wiederholungen, Playlists und Hate-or-Love-Swipes getrennt gespeichert werden.'
                : 'Sign in with Email, Google, or connect Spotify, SoundCloud, and Apple Music. Every account gets its own unique User ID to keep likes, favorites, listening history, skips, repeats, playlists, and Hate or Love swipes separated.'}
            </p>

            {authError && (
              <div
                role="alert"
                className="p-3 um-radius-sm bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300 space-y-2"
              >
                <p className="leading-relaxed">{authError}</p>
                {(authError.includes('Email/Password') ||
                  authError.includes('Safelist client IDs')) && (
                  <a
                    href="https://console.firebase.google.com/project/polar-cider-43x0l/authentication/providers"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-rose-200 underline underline-offset-2 hover:text-white"
                  >
                    {lang === 'de'
                      ? 'Firebase Console öffnen (Sign-in method)'
                      : 'Open Firebase Console (Sign-in method)'}
                  </a>
                )}
              </div>
            )}

            {authNotice && (
              <div
                role="status"
                className="p-3 um-radius-sm bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-300"
              >
                {authNotice}
              </div>
            )}

            {!authReady ? (
              <div className="flex items-center gap-2 text-xs text-[var(--um-text-muted)] py-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{lang === 'de' ? 'Prüfe Anmeldestatus…' : 'Checking account status…'}</span>
              </div>
            ) : !authUser ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-1">
                {/* Email / Password Sign-in & Register */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!emailInput.trim() || !passwordInput) return;
                    if (emailMode === 'register') {
                      onEmailRegister(emailInput, passwordInput, nameInput);
                    } else {
                      onEmailSignIn(emailInput, passwordInput);
                    }
                  }}
                  className="p-4 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--um-text-primary)]">
                      <Mail className="w-3.5 h-3.5 um-accent-text" />
                      <span>{lang === 'de' ? 'Mit E-Mail anmelden' : 'Sign in with Email'}</span>
                    </span>
                    <div className="inline-flex p-0.5 um-radius-sm bg-black/25 border border-[var(--um-border)]">
                      <button
                        type="button"
                        onClick={() => setEmailMode('login')}
                        className={`px-2.5 py-1 text-[11px] font-medium um-radius-sm transition-colors ${
                          emailMode === 'login'
                            ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                            : 'text-[var(--um-text-muted)]'
                        }`}
                      >
                        {lang === 'de' ? 'Anmelden' : 'Sign in'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmailMode('register')}
                        className={`px-2.5 py-1 text-[11px] font-medium um-radius-sm transition-colors ${
                          emailMode === 'register'
                            ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                            : 'text-[var(--um-text-muted)]'
                        }`}
                      >
                        {lang === 'de' ? 'Registrieren' : 'Sign up'}
                      </button>
                    </div>
                  </div>

                  {emailMode === 'register' && (
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder={lang === 'de' ? 'Anzeigename (optional)' : 'Display name (optional)'}
                      autoComplete="name"
                      className="w-full h-9 px-3 um-radius-sm bg-black/25 dark:bg-black/40 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] focus:outline-none focus:border-[var(--um-accent)]"
                    />
                  )}
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="name@beispiel.de"
                    autoComplete="email"
                    className="w-full h-9 px-3 um-radius-sm bg-black/25 dark:bg-black/40 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] focus:outline-none focus:border-[var(--um-accent)]"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder={lang === 'de' ? 'Passwort (min. 6 Zeichen)' : 'Password (min 6 chars)'}
                    autoComplete={emailMode === 'register' ? 'new-password' : 'current-password'}
                    className="w-full h-9 px-3 um-radius-sm bg-black/25 dark:bg-black/40 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] focus:outline-none focus:border-[var(--um-accent)]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all disabled:opacity-50 um-accent-ring"
                    >
                      {authBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <LogIn className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {emailMode === 'register'
                          ? lang === 'de'
                            ? 'Konto erstellen'
                            : 'Create account'
                          : lang === 'de'
                            ? 'Anmelden'
                            : 'Sign in'}
                      </span>
                    </button>
                    {emailMode === 'login' && (
                      <button
                        type="button"
                        disabled={authBusy || !emailInput.trim()}
                        onClick={() => onPasswordReset(emailInput)}
                        className="text-[11px] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] disabled:opacity-40"
                      >
                        {lang === 'de' ? 'Passwort vergessen?' : 'Forgot password?'}
                      </button>
                    )}
                  </div>
                </form>

                {/* Google + Music Services Quick Sign-In */}
                <div className="p-4 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)] space-y-3 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div className="text-xs font-semibold text-[var(--um-text-primary)]">
                      {lang === 'de' ? 'Schnell-Anmeldung & Dienste' : 'Quick Sign-In & Services'}
                    </div>
                    <button
                      type="button"
                      onClick={onGoogleSignIn}
                      disabled={authBusy}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 um-radius-sm bg-white text-[#0f1115] text-xs font-semibold hover:bg-zinc-100 transition-all disabled:opacity-50"
                    >
                      {authBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogIn className="w-4 h-4" />
                      )}
                      <span>{authBusy ? t.settings.adminSigningIn : t.settings.adminSignIn}</span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onTabChange('platforms')}
                        className="flex items-center gap-2 px-3 py-2 um-radius-sm border border-[var(--um-border)] bg-black/20 hover:bg-black/35 text-xs text-[var(--um-text-primary)] transition-colors"
                      >
                        <PlatformMark platform="spotify" size={16} />
                        <span className="truncate">
                          {spotifyStatus ? 'Spotify ✓' : 'Spotify'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onTabChange('platforms')}
                        className="flex items-center gap-2 px-3 py-2 um-radius-sm border border-[var(--um-border)] bg-black/20 hover:bg-black/35 text-xs text-[var(--um-text-primary)] transition-colors"
                      >
                        <PlatformMark platform="soundcloud" size={16} />
                        <span className="truncate">
                          {soundcloudStatus ? 'SoundCloud ✓' : 'SoundCloud'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onTabChange('platforms')}
                        className="flex items-center gap-2 px-3 py-2 um-radius-sm border border-[var(--um-border)] bg-black/20 hover:bg-black/35 text-xs text-[var(--um-text-primary)] transition-colors"
                      >
                        <PlatformMark platform="apple-music" size={16} />
                        <span className="truncate">Apple Music</span>
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-[var(--um-text-muted)] leading-relaxed">
                    {lang === 'de'
                      ? 'Hinweis: Spotify & SoundCloud verbindest du direkt unter „Connected Platforms“. Apple Music läuft im Katalog-Modus (persönlicher Login erfordert ein MusicKit-Token).'
                      : 'Note: Connect Spotify & SoundCloud in Connected Platforms. Apple Music runs in catalog mode (personal sign-in requires a MusicKit token).'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)]">
                  <div className="flex items-center gap-3 min-w-0">
                    {authUser.photoURL ? (
                      <img
                        src={authUser.photoURL}
                        alt={authUser.displayName || 'Account'}
                        className="w-10 h-10 rounded-full object-cover border border-[var(--um-border)] shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full um-accent-bg text-[#090b0f] flex items-center justify-center text-sm font-bold shrink-0">
                        {(authUser.displayName || authUser.email || 'U').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-semibold text-[var(--um-text-primary)] truncate">
                        {authUser.displayName || authUser.email}
                      </div>
                      {authUser.email && (
                        <div className="text-[11px] text-[var(--um-text-muted)] truncate">
                          {authUser.email}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 text-[11px] font-mono-num text-[var(--um-text-secondary)]">
                        <span className="text-[var(--um-text-muted)]">User-ID:</span>
                        <code className="truncate max-w-[200px] sm:max-w-[320px]">{authUser.uid}</code>
                        <button
                          type="button"
                          onClick={() => void handleCopyUid(authUser.uid)}
                          className="p-0.5 text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]"
                          title={lang === 'de' ? 'User-ID kopieren' : 'Copy User ID'}
                        >
                          {copiedUid ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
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

                {/* Email verification notice if unverified */}
                {!authUser.emailVerified && (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 um-radius-sm bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      <div className="space-y-1">
                        <p>
                          {lang === 'de'
                            ? 'Bitte bestätige kurz deine E-Mail-Adresse, um den Cloud-Sync für deine User-ID zu aktivieren. Solange werden deine Daten getrennt lokal unter dieser User-ID gespeichert.'
                            : 'Please verify your email address to enable cloud sync for your User ID. Meanwhile your data is stored separately locally under this User ID.'}
                        </p>
                        <p className="text-[11px] text-amber-300/80">
                          {lang === 'de'
                            ? 'Keine Mail erhalten? Prüfe deinen Spam-/Junk-Ordner auf eine Nachricht von noreply@polar-cider-43x0l.firebaseapp.com und klicke danach auf „Link senden“ (max. 1× pro Minute).'
                            : 'No email yet? Check your spam/junk folder for a message from noreply@polar-cider-43x0l.firebaseapp.com before clicking “Resend link”.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={onResendVerification}
                        className="px-3 py-1.5 um-radius-sm border border-amber-400/40 text-amber-100 hover:bg-amber-500/20"
                      >
                        {lang === 'de' ? 'Link senden' : 'Resend link'}
                      </button>
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={onRefreshVerification}
                        className="inline-flex items-center gap-1 px-3 py-1.5 um-radius-sm bg-amber-400 text-[#090b0f] font-semibold"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{lang === 'de' ? 'Prüfen' : 'Verify'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Linked Music Services Overview */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onTabChange('platforms')}
                    className="flex items-center justify-between gap-2 p-3 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)] hover:border-[var(--um-border-strong)] text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <PlatformMark platform="spotify" size={18} />
                      <span className="text-xs font-medium truncate">Spotify</span>
                    </span>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        spotifyStatus ? 'text-emerald-400' : 'text-[var(--um-text-muted)]'
                      }`}
                    >
                      {spotifyStatus
                        ? lang === 'de'
                          ? 'Verbunden'
                          : 'Connected'
                        : lang === 'de'
                          ? 'Verbinden'
                          : 'Connect'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onTabChange('platforms')}
                    className="flex items-center justify-between gap-2 p-3 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)] hover:border-[var(--um-border-strong)] text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <PlatformMark platform="soundcloud" size={18} />
                      <span className="text-xs font-medium truncate">SoundCloud</span>
                    </span>
                    <span
                      className={`text-[11px] font-medium shrink-0 ${
                        soundcloudStatus ? 'text-emerald-400' : 'text-[var(--um-text-muted)]'
                      }`}
                    >
                      {soundcloudStatus
                        ? lang === 'de'
                          ? 'Verbunden'
                          : 'Connected'
                        : lang === 'de'
                          ? 'Verbinden'
                          : 'Connect'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onTabChange('platforms')}
                    className="flex items-center justify-between gap-2 p-3 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)] hover:border-[var(--um-border-strong)] text-left"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <PlatformMark platform="apple-music" size={18} />
                      <span className="text-xs font-medium truncate">Apple Music</span>
                    </span>
                    <span className="text-[11px] font-medium text-emerald-400 shrink-0">
                      {lang === 'de' ? 'Katalog aktiv' : 'Catalog'}
                    </span>
                  </button>
                </div>

                {isAdmin && (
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
                )}
              </div>
            )}
          </section>

          {/* Windows Desktop App, Setup.exe & Auto-Update — very bottom of Settings */}
          <div className="lg:col-span-2 space-y-3">
            <DesktopInstallerCard
              lang={lang}
              pwa={pwa}
              onOpenPlatforms={() => onTabChange('platforms')}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 um-radius-sm border border-[var(--um-border)] bg-black/15 dark:bg-white/[0.03] text-xs">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-medium text-[var(--um-text-primary)]">
                  {lang === 'de'
                    ? 'Automatische Hintergrund-Updates'
                    : 'Automatic background updates'}
                </div>
                <p className="text-[11px] text-[var(--um-text-secondary)] leading-relaxed">
                  {lang === 'de'
                    ? 'Prüft bei jedem Start auf neue Versionen sowie kleine Korrekturen und Einstellungen derselben Version und aktualisiert automatisch im Hintergrund.'
                    : 'Checks on every launch for new versions as well as same-version fixes and settings, updating automatically in the background.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={pwa.autoUpdateEnabled}
                onClick={() => pwa.setAutoUpdateEnabled(!pwa.autoUpdateEnabled)}
                className={`px-3.5 py-1.5 um-radius-sm text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
                  pwa.autoUpdateEnabled
                    ? 'um-accent-bg text-[#090b0f] border-transparent'
                    : 'border-[var(--um-border-strong)] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
                }`}
              >
                {pwa.autoUpdateEnabled
                  ? lang === 'de'
                    ? 'Aktiv'
                    : 'On'
                  : lang === 'de'
                    ? 'Aus'
                    : 'Off'}
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 um-radius-sm border border-[var(--um-border)] bg-black/15 dark:bg-white/[0.03] text-xs text-[var(--um-text-secondary)]">
              <span className="inline-flex items-center gap-2 font-medium text-[var(--um-text-primary)]">
                <Download className="w-3.5 h-3.5 um-accent-text shrink-0" />
                <span>{pwa.isInstalled ? t.desktop.installedShort : t.desktop.setupShort}</span>
              </span>
              <span className="font-mono-num text-[11px] text-[var(--um-text-muted)]">
                v{pwa.appVersion}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
