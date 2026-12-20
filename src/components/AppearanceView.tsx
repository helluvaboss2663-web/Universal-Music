import {
  ImagePlus,
  LayoutGrid,
  LayoutList,
  Moon,
  Move,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AppearanceSettings,
  BgPositionMode,
  BgSizeMode,
  HomeLayoutMode,
  Language,
  RecentWallpaperEntry,
  TrackItem,
} from '../types';
import { getCopy } from '../lib/i18n';
import {
  ACCENT_SWATCHES,
  DEFAULT_APPEARANCE,
  PRESET_WALLPAPERS,
  THEME_PRESETS,
} from '../lib/presets';
import { validateWallpaperFile } from '../lib/wallpaperDb';

interface AppearanceViewProps {
  lang: Language;
  appearance: AppearanceSettings;
  customWallpaperUrl: string | null;
  recentWallpapers?: RecentWallpaperEntry[];
  historyCustomUrls?: Record<string, string>;
  previewTracks?: TrackItem[];
  onUpdate: (patch: Partial<AppearanceSettings>) => void;
  onSelectRecentWallpaper?: (entry: RecentWallpaperEntry) => void;
  onUploadWallpaper: (file: File) => Promise<void>;
  onRemoveCustomWallpaper: () => Promise<void>;
  onResetAll: () => Promise<void>;
}

const POSITION_OPTIONS: Array<{
  value: BgPositionMode;
  labelDe: string;
  labelEn: string;
  x: number;
  y: number;
}> = [
  { value: 'top left', labelDe: 'Oben links', labelEn: 'Top left', x: 0, y: 0 },
  { value: 'top', labelDe: 'Oben', labelEn: 'Top', x: 50, y: 0 },
  { value: 'top right', labelDe: 'Oben rechts', labelEn: 'Top right', x: 100, y: 0 },
  { value: 'left', labelDe: 'Links', labelEn: 'Left', x: 0, y: 50 },
  { value: 'center', labelDe: 'Mitte', labelEn: 'Center', x: 50, y: 50 },
  { value: 'right', labelDe: 'Rechts', labelEn: 'Right', x: 100, y: 50 },
  { value: 'bottom left', labelDe: 'Unten links', labelEn: 'Bottom left', x: 0, y: 100 },
  { value: 'bottom', labelDe: 'Unten', labelEn: 'Bottom', x: 50, y: 100 },
  { value: 'bottom right', labelDe: 'Unten rechts', labelEn: 'Bottom right', x: 100, y: 100 },
];

export function AppearanceView({
  lang,
  appearance,
  customWallpaperUrl,
  recentWallpapers = [],
  historyCustomUrls = {},
  previewTracks = [],
  onUpdate,
  onSelectRecentWallpaper,
  onUploadWallpaper,
  onRemoveCustomWallpaper,
  onResetAll,
}: AppearanceViewProps) {
  const t = getCopy(lang);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [panning, setPanning] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const offsetX = Math.max(0, Math.min(100, appearance.wallpaperOffsetX ?? 50));
  const offsetY = Math.max(0, Math.min(100, appearance.wallpaperOffsetY ?? 50));
  const zoomPct = Math.max(50, Math.min(250, appearance.wallpaperZoom ?? 100));

  const previewWallpaperUrl =
    appearance.wallpaperSource === 'custom' && customWallpaperUrl
      ? customWallpaperUrl
      : appearance.wallpaperSource === 'preset' && appearance.wallpaperPresetId
        ? PRESET_WALLPAPERS.find((w) => w.id === appearance.wallpaperPresetId)?.url ?? null
        : null;

  const handlePanStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!previewWallpaperUrl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startOffsetX: offsetX,
      startOffsetY: offsetY,
    };
    setPanning(true);
  };

  const handlePanMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    const rect = previewRef.current?.getBoundingClientRect();
    if (!state || !rect || state.pointerId !== e.pointerId) return;

    const dxPct = ((e.clientX - state.startX) / Math.max(120, rect.width)) * 100;
    const dyPct = ((e.clientY - state.startY) / Math.max(80, rect.height)) * 100;
    // Invert drag so pulling right moves the image right (revealing the left side)
    const nextX = Math.round(Math.max(0, Math.min(100, state.startOffsetX - dxPct)));
    const nextY = Math.round(Math.max(0, Math.min(100, state.startOffsetY - dyPct)));

    onUpdate({
      wallpaperOffsetX: nextX,
      wallpaperOffsetY: nextY,
      themeId: 'custom',
    });
  };

  const handlePanEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      setPanning(false);
    }
  };

  const zoomPctRef = useRef(zoomPct);
  zoomPctRef.current = zoomPct;
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    const el = previewRef.current;
    if (!el || !previewWallpaperUrl) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 5 : -5;
      const current = zoomPctRef.current;
      const nextZoom = Math.max(50, Math.min(250, current + delta));
      if (nextZoom !== current) {
        onUpdateRef.current({ wallpaperZoom: nextZoom, themeId: 'custom' });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [previewWallpaperUrl]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const validationError = validateWallpaperFile(file);
    if (validationError) {
      setUploadError(validationError);
      return;
    }
    setUploadError(null);
    try {
      await onUploadWallpaper(file);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Hintergrundbild konnte nicht gespeichert werden.',
      );
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <section className="um-glass um-radius p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)]">
            {t.appearance.title}
          </h1>
          <p className="text-sm text-[var(--um-text-secondary)]">
            {t.appearance.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onResetAll()}
          className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 self-start sm:self-end um-accent-ring"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{t.appearance.resetAll}</span>
        </button>
      </section>

      {/* Home Feed Layout Customizer & Live Preview */}
      <section className="um-glass um-radius p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-[var(--um-text-primary)]">
            {t.appearance.homeFeedTitle}
          </h2>
          <p className="text-xs text-[var(--um-text-secondary)]">
            {t.appearance.homeFeedSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.15fr] gap-6 items-start">
          {/* Controls */}
          <div className="space-y-5">
            {/* Layout Presets */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--um-text-secondary)]">
                {t.appearance.homeLayoutLabel}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      id: 'editorial',
                      labelDe: 'Klassisch',
                      labelEn: 'Classic',
                      descDe: 'Karten + 2-Spalten-Listen',
                      descEn: 'Cards + split lists',
                      Icon: LayoutGrid,
                    },
                    {
                      id: 'grid',
                      labelDe: 'Cover-Galerie',
                      labelEn: 'Cover Gallery',
                      descDe: 'Alle Bereiche als Cover',
                      descEn: 'Cover grids everywhere',
                      Icon: LayoutGrid,
                    },
                    {
                      id: 'compact',
                      labelDe: 'Kompaktliste',
                      labelEn: 'Compact List',
                      descDe: 'Maximale Titel-Dichte',
                      descEn: 'High-density track rows',
                      Icon: LayoutList,
                    },
                    {
                      id: 'showcase',
                      labelDe: 'Spotlight',
                      labelEn: 'Spotlight',
                      descDe: 'Großer Fokus-Titel oben',
                      descEn: 'Featured hero banner top',
                      Icon: Sparkles,
                    },
                  ] as Array<{
                    id: HomeLayoutMode;
                    labelDe: string;
                    labelEn: string;
                    descDe: string;
                    descEn: string;
                    Icon: typeof LayoutGrid;
                  }>
                ).map((opt) => {
                  const active = (appearance.homeLayout || 'editorial') === opt.id;
                  const Icon = opt.Icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ homeLayout: opt.id })}
                      className={`p-3 um-radius-sm border text-left transition-all um-accent-ring ${
                        active
                          ? 'border-[var(--um-accent)] bg-[var(--um-panel-elevated)]'
                          : 'border-[var(--um-border)] bg-black/10 dark:bg-white/[0.03] hover:border-[var(--um-border-strong)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-[var(--um-text-primary)]">
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'um-accent-text' : 'text-[var(--um-text-muted)]'
                          }`}
                        />
                        <span className="truncate">
                          {lang === 'de' ? opt.labelDe : opt.labelEn}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--um-text-muted)] mt-1 truncate">
                        {lang === 'de' ? opt.descDe : opt.descEn}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Columns per Row */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--um-text-secondary)]">
                  {t.appearance.homeColumnsLabel}
                </span>
                <span className="font-mono-num text-[var(--um-text-muted)]">
                  {appearance.homeColumns || 5}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5 p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)]">
                {([3, 4, 5, 6] as const).map((cols) => {
                  const active = (appearance.homeColumns || 5) === cols;
                  return (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => onUpdate({ homeColumns: cols })}
                      className={`py-1.5 text-xs font-mono-num font-medium um-radius-sm transition-colors ${
                        active
                          ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] shadow-sm'
                          : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                      }`}
                    >
                      {cols}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Visible Sections */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--um-text-secondary)]">
                {t.appearance.homeSectionsLabel}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    {
                      key: 'homeShowRecentlyPlayed',
                      label: t.home.recentlyPlayed,
                    },
                    {
                      key: 'homeShowRecentSearches',
                      label: t.home.recentSearches,
                    },
                    {
                      key: 'homeShowPopular',
                      label: t.home.popular,
                    },
                    {
                      key: 'homeShowNewReleases',
                      label: t.home.newReleases,
                    },
                    {
                      key: 'homeShowFavorites',
                      label: t.home.favorites,
                    },
                  ] as Array<{
                    key:
                      | 'homeShowRecentlyPlayed'
                      | 'homeShowRecentSearches'
                      | 'homeShowPopular'
                      | 'homeShowNewReleases'
                      | 'homeShowFavorites';
                    label: string;
                  }>
                ).map((sec) => {
                  const enabled = appearance[sec.key] !== false;
                  return (
                    <button
                      key={sec.key}
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() => onUpdate({ [sec.key]: !enabled })}
                      className={`px-3 py-2 um-radius-sm border flex items-center justify-between gap-2 text-left text-xs transition-colors um-accent-ring ${
                        enabled
                          ? 'border-[var(--um-border-strong)] bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                          : 'border-[var(--um-border)] text-[var(--um-text-muted)] opacity-70 hover:opacity-100'
                      }`}
                    >
                      <span className="truncate font-medium">{sec.label}</span>
                      <span
                        className={`text-[10px] font-semibold shrink-0 ${
                          enabled ? 'um-accent-text' : 'text-[var(--um-text-muted)]'
                        }`}
                      >
                        {enabled ? (lang === 'de' ? 'An' : 'On') : lang === 'de' ? 'Aus' : 'Off'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Miniature Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--um-text-secondary)]">
                {t.appearance.homePreviewTitle}
              </span>
              <span className="font-mono-num text-[11px] text-[var(--um-text-muted)]">
                {appearance.homeLayout || 'editorial'} · {appearance.homeColumns || 5} cols
              </span>
            </div>
            <HomeFeedMiniPreview
              lang={lang}
              appearance={appearance}
              wallpaperUrl={previewWallpaperUrl}
              previewTracks={previewTracks}
            />
          </div>
        </div>
      </section>

      {/* Themes Gallery */}
      <section className="um-glass um-radius p-6 space-y-4">
        <h2 className="text-lg font-semibold text-[var(--um-text-primary)]">
          {t.appearance.themes}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {THEME_PRESETS.map((theme) => {
            const active = appearance.themeId === theme.id;
            const presetBg = PRESET_WALLPAPERS.find(
              (w) => w.id === theme.patch.wallpaperPresetId,
            );
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => onUpdate({ ...theme.patch, themeId: theme.id })}
                className={`text-left um-radius-sm overflow-hidden border transition-all um-accent-ring ${
                  active
                    ? 'border-[var(--um-accent)] ring-1 ring-[var(--um-accent)]/40'
                    : 'border-[var(--um-border)] hover:border-[var(--um-border-strong)]'
                }`}
              >
                <div className="relative h-20 w-full bg-[#0d1016] overflow-hidden">
                  {presetBg && (
                    <img
                      src={presetBg.url}
                      alt={lang === 'de' ? theme.nameDe : theme.nameEn}
                      className="w-full h-full object-cover"
                      style={{
                        filter: `blur(${Math.min(4, (theme.patch.wallpaperBlur ?? 0) / 3)}px) brightness(${(theme.patch.wallpaperBrightness ?? 80) / 100})`,
                      }}
                    />
                  )}
                  <div
                    className="absolute inset-x-3 bottom-2.5 h-7 rounded-md border flex items-center justify-between px-2.5"
                    style={{
                      backgroundColor:
                        theme.patch.themeMode === 'light'
                          ? `rgba(255,255,255,${theme.patch.panelOpacity ?? 0.78})`
                          : `rgba(13,16,22,${theme.patch.panelOpacity ?? 0.68})`,
                      borderColor:
                        theme.patch.themeMode === 'light'
                          ? 'rgba(15,23,42,0.12)'
                          : 'rgba(255,255,255,0.14)',
                    }}
                  >
                    <span
                      className="text-xs font-semibold truncate"
                      style={{
                        color: theme.patch.themeMode === 'light' ? '#0f172a' : '#f4f4f6',
                      }}
                    >
                      {lang === 'de' ? theme.nameDe : theme.nameEn}
                    </span>
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: theme.patch.accentColor }}
                    />
                  </div>
                </div>
                <div className="p-3 bg-[var(--um-panel-elevated)] text-xs text-[var(--um-text-secondary)]">
                  {lang === 'de' ? theme.descriptionDe : theme.descriptionEn}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Customizer Grid: Wallpaper left, Controls right */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* Custom Wallpaper Panel */}
        <section className="um-glass um-radius p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-[var(--um-text-primary)]">
              {t.appearance.wallpaper}
            </h2>
            <button
              type="button"
              onClick={() =>
                onUpdate({
                  wallpaperSource: 'none',
                  wallpaperPresetId: null,
                })
              }
              className="text-xs text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]"
            >
              {t.appearance.removeWallpaper}
            </button>
          </div>

          {/* Drag & Drop zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              void handleFile(file);
            }}
            className={`relative border-2 border-dashed um-radius p-6 text-center transition-colors ${
              dragging
                ? 'border-[var(--um-accent)] bg-[var(--um-accent)]/10'
                : 'border-[var(--um-border-strong)] bg-black/15 dark:bg-black/25'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                void handleFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-full bg-[var(--um-panel-elevated)] border border-[var(--um-border)] flex items-center justify-center text-[var(--um-text-primary)]">
                {dragging ? <Upload className="w-5 h-5" /> : <ImagePlus className="w-5 h-5" />}
              </div>
              <div className="text-sm font-medium text-[var(--um-text-primary)]">
                {t.appearance.dropTitle}
              </div>
              <p className="text-xs text-[var(--um-text-muted)] max-w-sm">
                {t.appearance.dropHint}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all um-accent-ring"
                >
                  {t.appearance.chooseFile}
                </button>
                {customWallpaperUrl && (
                  <button
                    type="button"
                    onClick={() => onRemoveCustomWallpaper()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 um-radius-sm border border-[var(--um-border)] text-xs text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.appearance.resetWallpaper}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {uploadError && (
            <p role="alert" className="text-xs text-rose-400">
              {uploadError}
            </p>
          )}

          {/* Active custom wallpaper indicator */}
          {customWallpaperUrl && (
            <div
              className={`flex items-center justify-between gap-3 p-2.5 um-radius-sm border ${
                appearance.wallpaperSource === 'custom'
                  ? 'border-[var(--um-accent)] bg-[var(--um-panel-elevated)]'
                  : 'border-[var(--um-border)]'
              }`}
            >
              <button
                type="button"
                onClick={() => onUpdate({ wallpaperSource: 'custom', themeId: 'custom' })}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                <img
                  src={customWallpaperUrl}
                  alt={appearance.wallpaperCustomName || 'Eigenes Hintergrundbild'}
                  className="w-16 h-10 object-cover rounded border border-[var(--um-border)] shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--um-text-primary)] truncate">
                    {appearance.wallpaperCustomName || 'Eigenes Bild'}
                  </div>
                  <div className="text-[11px] text-[var(--um-text-muted)]">
                    {appearance.wallpaperSource === 'custom' ? 'Aktiv' : 'Klicken zum Aktivieren'}
                  </div>
                </div>
              </button>
            </div>
          )}

          {/* Last 5 used backgrounds */}
          {recentWallpapers.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--um-text-secondary)]">
                  {lang === 'de' ? 'Zuletzt benutzt' : 'Recently used'}
                </span>
                <span className="font-mono-num text-[11px] text-[var(--um-text-muted)]">
                  {recentWallpapers.length}/5
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {recentWallpapers.slice(0, 5).map((entry) => {
                  const thumbUrl =
                    entry.source === 'preset' && entry.presetId
                      ? PRESET_WALLPAPERS.find((w) => w.id === entry.presetId)?.url ?? null
                      : entry.customBlobId
                        ? historyCustomUrls[entry.customBlobId] ?? null
                        : null;
                  const active =
                    entry.source === 'preset'
                      ? appearance.wallpaperSource === 'preset' &&
                        appearance.wallpaperPresetId === entry.presetId
                      : appearance.wallpaperSource === 'custom' &&
                        Boolean(entry.label) &&
                        appearance.wallpaperCustomName === entry.label;
                  if (!thumbUrl) return null;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => {
                        if (onSelectRecentWallpaper) {
                          onSelectRecentWallpaper(entry);
                        } else if (entry.source === 'preset' && entry.presetId) {
                          onUpdate({
                            wallpaperSource: 'preset',
                            wallpaperPresetId: entry.presetId,
                            themeId: 'custom',
                          });
                        }
                      }}
                      title={entry.label}
                      className={`group relative aspect-[16/9] um-radius-sm overflow-hidden border transition-all um-accent-ring ${
                        active
                          ? 'border-[var(--um-accent)] ring-1 ring-[var(--um-accent)]/50'
                          : 'border-[var(--um-border)] hover:border-[var(--um-border-strong)]'
                      }`}
                    >
                      <img
                        src={thumbUrl}
                        alt={entry.label}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-2 py-1.5 text-left">
                        <span className="block text-[10px] font-medium text-white truncate">
                          {entry.label}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Preset Wallpapers */}
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-[var(--um-text-secondary)]">
              {t.appearance.presetWallpapers}
            </div>
            <div className="grid grid-cols-2 gap-3">
              {PRESET_WALLPAPERS.map((wp) => {
                const active =
                  appearance.wallpaperSource === 'preset' &&
                  appearance.wallpaperPresetId === wp.id;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        wallpaperSource: 'preset',
                        wallpaperPresetId: wp.id,
                        themeId: 'custom',
                      })
                    }
                    className={`group relative aspect-[16/9] um-radius-sm overflow-hidden border transition-all um-accent-ring ${
                      active
                        ? 'border-[var(--um-accent)] ring-1 ring-[var(--um-accent)]/50'
                        : 'border-[var(--um-border)] hover:border-[var(--um-border-strong)]'
                    }`}
                  >
                    <img
                      src={wp.url}
                      alt={lang === 'de' ? wp.nameDe : wp.nameEn}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-2.5 py-2 text-left">
                      <span className="text-xs font-medium text-white">
                        {lang === 'de' ? wp.nameDe : wp.nameEn}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Interactive Wallpaper Framing & Zoom Controls */}
          <div className="space-y-4 pt-3 border-t border-[var(--um-border)]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-[var(--um-text-secondary)]">
                {t.appearance.bgPosition} &amp; {t.appearance.zoom}
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdate({
                    wallpaperSize: 'cover',
                    wallpaperPosition: 'center',
                    wallpaperOffsetX: 50,
                    wallpaperOffsetY: 50,
                    wallpaperZoom: 100,
                    themeId: 'custom',
                  })
                }
                className="text-[11px] font-medium text-[var(--um-accent)] hover:underline whitespace-nowrap"
              >
                {t.appearance.resetFraming}
              </button>
            </div>

            {/* Interactive 16:9 Live Preview */}
            {previewWallpaperUrl && (
              <div className="space-y-1.5">
                <div
                  ref={previewRef}
                  onPointerDown={handlePanStart}
                  onPointerMove={handlePanMove}
                  onPointerUp={handlePanEnd}
                  onPointerCancel={handlePanEnd}
                  className={`relative aspect-[16/9] w-full um-radius-sm overflow-hidden border border-[var(--um-border-strong)] bg-[var(--um-bg-base)] select-none touch-none ${
                    panning ? 'cursor-grabbing' : 'cursor-grab'
                  }`}
                >
                  <div
                    className="w-full h-full will-change-transform"
                    style={{
                      backgroundImage: `url("${previewWallpaperUrl}")`,
                      backgroundSize: appearance.wallpaperSize,
                      backgroundPosition: `${offsetX}% ${offsetY}%`,
                      backgroundRepeat: 'no-repeat',
                      transformOrigin: `${offsetX}% ${offsetY}%`,
                      filter: `blur(${Math.min(8, appearance.wallpaperBlur / 2)}px) brightness(${appearance.wallpaperBrightness / 100})`,
                      transform: `scale(${zoomPct / 100})`,
                    }}
                  />
                  {/* Subtle focal crosshair while panning */}
                  <div
                    className={`pointer-events-none absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)] transition-opacity ${
                      panning ? 'opacity-100' : 'opacity-45'
                    }`}
                    style={{ left: `${offsetX}%`, top: `${offsetY}%` }}
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent px-2.5 py-2 flex items-center justify-between text-[11px] text-white/90">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Move className="w-3 h-3 shrink-0" />
                      <span className="truncate">{t.appearance.previewLabel}</span>
                    </span>
                    <span className="font-mono-num shrink-0 ml-2">
                      {zoomPct}%
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Scaling Mode (Cover / Contain / Original) + 3x3 Position Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-start">
              <div className="space-y-3.5">
                <div className="space-y-2">
                  <label className="text-xs font-medium text-[var(--um-text-secondary)] block">
                    {t.appearance.bgSize}
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)]">
                    {(
                      [
                        { id: 'cover', label: t.appearance.sizeCover },
                        { id: 'contain', label: t.appearance.sizeContain },
                        { id: 'auto', label: t.appearance.sizeAuto },
                      ] as Array<{ id: BgSizeMode; label: string }>
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() =>
                          onUpdate({ wallpaperSize: mode.id, themeId: 'custom' })
                        }
                        className={`px-2 py-1.5 text-[11px] font-medium um-radius-sm transition-colors whitespace-nowrap ${
                          appearance.wallpaperSize === mode.id
                            ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                            : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Zoom Slider with quick - / + step buttons */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--um-text-secondary)]">
                      {t.appearance.zoom}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdate({
                            wallpaperZoom: Math.max(50, zoomPct - 10),
                            themeId: 'custom',
                          })
                        }
                        className="p-1 um-radius-sm border border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface"
                        aria-label="Herauszoomen"
                      >
                        <ZoomOut className="w-3 h-3" />
                      </button>
                      <span className="font-mono-num text-[var(--um-text-primary)] w-11 text-center">
                        {zoomPct} %
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdate({
                            wallpaperZoom: Math.min(250, zoomPct + 10),
                            themeId: 'custom',
                          })
                        }
                        className="p-1 um-radius-sm border border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface"
                        aria-label="Hineinzoomen"
                      >
                        <ZoomIn className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={250}
                    step={1}
                    value={zoomPct}
                    onChange={(e) =>
                      onUpdate({
                        wallpaperZoom: Number(e.target.value),
                        themeId: 'custom',
                      })
                    }
                    className="um-slider w-full"
                  />
                </div>
              </div>

              {/* 3x3 Visual Anchor Picker */}
              <div className="space-y-2">
                <span className="text-xs font-medium text-[var(--um-text-secondary)] block">
                  {lang === 'de' ? 'Schnellposition' : 'Quick anchor'}
                </span>
                <div className="grid grid-cols-3 gap-1.5 p-1.5 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)] w-fit">
                  {POSITION_OPTIONS.map((opt) => {
                    const active =
                      Math.abs(offsetX - opt.x) < 4 && Math.abs(offsetY - opt.y) < 4;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        title={lang === 'de' ? opt.labelDe : opt.labelEn}
                        aria-label={lang === 'de' ? opt.labelDe : opt.labelEn}
                        onClick={() =>
                          onUpdate({
                            wallpaperPosition: opt.value,
                            wallpaperOffsetX: opt.x,
                            wallpaperOffsetY: opt.y,
                            themeId: 'custom',
                          })
                        }
                        className={`w-7 h-7 rounded flex items-center justify-center border transition-colors ${
                          active
                            ? 'um-accent-bg border-transparent text-[#090b0f]'
                            : 'border-[var(--um-border)] bg-black/20 hover:bg-[var(--um-panel-hover)] text-[var(--um-text-muted)]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            active ? 'bg-[#090b0f]' : 'bg-current'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Fine X / Y Framing Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SliderField
                label={t.appearance.offsetX}
                value={offsetX}
                min={0}
                max={100}
                step={1}
                display={`${offsetX} %`}
                onChange={(v) =>
                  onUpdate({ wallpaperOffsetX: v, themeId: 'custom' })
                }
              />
              <SliderField
                label={t.appearance.offsetY}
                value={offsetY}
                min={0}
                max={100}
                step={1}
                display={`${offsetY} %`}
                onChange={(v) =>
                  onUpdate({ wallpaperOffsetY: v, themeId: 'custom' })
                }
              />
            </div>
          </div>
        </section>

        {/* Live Sliders, Glass & Color Controls */}
        <section className="um-glass um-radius p-6 space-y-5">
          {/* Dark / Light & Glass Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() =>
                onUpdate({
                  themeMode: appearance.themeMode === 'dark' ? 'light' : 'dark',
                  themeId: 'custom',
                })
              }
              className="flex items-center justify-between px-4 py-3 um-radius-sm border border-[var(--um-border)] um-hover-surface text-left"
            >
              <span className="text-sm font-medium text-[var(--um-text-primary)]">
                {t.appearance.darkMode}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--um-text-secondary)]">
                {appearance.themeMode === 'dark' ? (
                  <>
                    <Moon className="w-4 h-4 um-accent-text" />
                    <span>An</span>
                  </>
                ) : (
                  <>
                    <Sun className="w-4 h-4 um-accent-text" />
                    <span>Aus</span>
                  </>
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdate({ glassEnabled: !appearance.glassEnabled, themeId: 'custom' })
              }
              className="flex items-center justify-between px-4 py-3 um-radius-sm border border-[var(--um-border)] um-hover-surface text-left"
            >
              <span className="text-sm font-medium text-[var(--um-text-primary)] truncate">
                Glass Panels
              </span>
              <span
                className={`text-xs font-medium ${
                  appearance.glassEnabled ? 'um-accent-text' : 'text-[var(--um-text-muted)]'
                }`}
              >
                {appearance.glassEnabled ? 'An' : 'Aus'}
              </span>
            </button>
          </div>

          {/* Sliders */}
          <div className="space-y-4 pt-2 border-t border-[var(--um-border)]">
            <SliderField
              label={t.appearance.blur}
              value={appearance.wallpaperBlur}
              min={0}
              max={32}
              step={1}
              display={`${appearance.wallpaperBlur} px`}
              onChange={(v) => onUpdate({ wallpaperBlur: v, themeId: 'custom' })}
            />
            <SliderField
              label={t.appearance.brightness}
              value={appearance.wallpaperBrightness}
              min={20}
              max={150}
              step={1}
              display={`${appearance.wallpaperBrightness} %`}
              onChange={(v) => onUpdate({ wallpaperBrightness: v, themeId: 'custom' })}
            />
            <SliderField
              label={t.appearance.transparency}
              value={Math.round(appearance.panelOpacity * 100)}
              min={15}
              max={96}
              step={1}
              display={`${Math.round(appearance.panelOpacity * 100)} %`}
              onChange={(v) => onUpdate({ panelOpacity: v / 100, themeId: 'custom' })}
            />
            <SliderField
              label={t.appearance.radius}
              value={appearance.borderRadius}
              min={0}
              max={24}
              step={1}
              display={`${appearance.borderRadius} px`}
              onChange={(v) => onUpdate({ borderRadius: v, themeId: 'custom' })}
            />
          </div>

          {/* Accent Color */}
          <div className="space-y-3 pt-2 border-t border-[var(--um-border)]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--um-text-secondary)]">
                {t.appearance.accentColor}
              </span>
              <span className="font-mono-num text-xs text-[var(--um-text-muted)]">
                {appearance.accentColor.toUpperCase()}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {ACCENT_SWATCHES.map((sw) => {
                const active =
                  appearance.accentColor.toLowerCase() === sw.hex.toLowerCase();
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.name}
                    aria-label={sw.name}
                    onClick={() => onUpdate({ accentColor: sw.hex, themeId: 'custom' })}
                    className={`w-8 h-8 rounded-full border-2 transition-transform hover:scale-110 um-accent-ring ${
                      active ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                );
              })}
              <label
                className="relative w-8 h-8 rounded-full border border-[var(--um-border-strong)] overflow-hidden cursor-pointer hover:scale-110 transition-transform"
                title="Eigene Farbe wählen"
              >
                <input
                  type="color"
                  value={appearance.accentColor}
                  onChange={(e) =>
                    onUpdate({ accentColor: e.target.value, themeId: 'custom' })
                  }
                  className="absolute -inset-2 w-12 h-12 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--um-border)] flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--um-text-muted)]">
              {t.appearance.savedNote}
            </span>
            <button
              type="button"
              onClick={() => onUpdate({ ...DEFAULT_APPEARANCE })}
              className="text-xs font-medium text-[var(--um-accent)] hover:underline whitespace-nowrap shrink-0"
            >
              Standard
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--um-text-secondary)]">{label}</span>
        <span className="font-mono-num text-[var(--um-text-primary)]">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="um-slider w-full"
      />
    </div>
  );
}

const MINI_GRID_COLS: Record<3 | 4 | 5 | 6, string> = {
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

function HomeFeedMiniPreview({
  lang,
  appearance,
  wallpaperUrl,
  previewTracks,
}: {
  lang: Language;
  appearance: AppearanceSettings;
  wallpaperUrl: string | null;
  previewTracks: TrackItem[];
}) {
  const isDark = appearance.themeMode === 'dark';
  const layout = appearance.homeLayout || 'editorial';
  const cols: 3 | 4 | 5 | 6 =
    appearance.homeColumns === 3 ||
    appearance.homeColumns === 4 ||
    appearance.homeColumns === 5 ||
    appearance.homeColumns === 6
      ? appearance.homeColumns
      : 5;

  const panelBg = isDark
    ? `rgba(13, 16, 22, ${appearance.panelOpacity})`
    : `rgba(255, 255, 255, ${appearance.panelOpacity})`;
  const borderCol = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.12)';
  const textPrimary = isDark ? '#f4f4f6' : '#0f172a';
  const textMuted = isDark ? '#9ca3af' : '#64748b';
  const radius = Math.min(12, Math.max(2, Math.round(appearance.borderRadius * 0.55)));

  const items = Array.from({ length: cols }).map((_, i) => previewTracks[i] ?? null);
  const showRecent = appearance.homeShowRecentlyPlayed !== false;
  const showSearches = appearance.homeShowRecentSearches !== false;
  const showPopular = appearance.homeShowPopular !== false;
  const showNewReleases = appearance.homeShowNewReleases !== false;
  const showFavorites = appearance.homeShowFavorites !== false;

  const renderMiniCards = (label: string, offset = 0) => (
    <div className="space-y-1.5">
      <div className="text-[9px] font-semibold" style={{ color: textPrimary }}>
        {label}
      </div>
      <div className={`grid ${MINI_GRID_COLS[cols]} gap-1.5`}>
        {items.map((tr, idx) => {
          const item = previewTracks[idx + offset] ?? tr;
          return (
            <div
              key={`${label}-${idx}`}
              className="p-1 border overflow-hidden"
              style={{
                backgroundColor: panelBg,
                borderColor: borderCol,
                borderRadius: `${radius}px`,
              }}
            >
              <div
                className="aspect-square w-full overflow-hidden mb-1 flex items-center justify-center"
                style={{
                  borderRadius: `${Math.max(2, radius - 2)}px`,
                  background: item?.coverUrl
                    ? undefined
                    : `linear-gradient(135deg, ${appearance.accentColor}44, ${isDark ? '#1e293b' : '#cbd5e1'})`,
                }}
              >
                {item?.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: appearance.accentColor, opacity: 0.75 }}
                  />
                )}
              </div>
              <div
                className="text-[8px] font-semibold truncate"
                style={{ color: textPrimary }}
              >
                {item?.title ?? `Track ${idx + 1}`}
              </div>
              <div className="text-[7px] truncate" style={{ color: textMuted }}>
                {item?.artist ?? 'Artist'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderMiniList = (label: string, offset = 0) => (
    <div
      className="p-2 border space-y-1"
      style={{
        backgroundColor: panelBg,
        borderColor: borderCol,
        borderRadius: `${radius}px`,
      }}
    >
      <div className="text-[9px] font-semibold mb-1" style={{ color: textPrimary }}>
        {label}
      </div>
      {[0, 1, 2].map((idx) => {
        const item = previewTracks[idx + offset] ?? null;
        return (
          <div key={`${label}-row-${idx}`} className="flex items-center gap-1.5">
            <div
              className="w-4 h-4 shrink-0 overflow-hidden"
              style={{
                borderRadius: `${Math.max(2, Math.round(radius * 0.5))}px`,
                background: `linear-gradient(135deg, ${appearance.accentColor}55, ${isDark ? '#1e293b' : '#cbd5e1'})`,
              }}
            >
              {item?.coverUrl && (
                <img
                  src={item.coverUrl}
                  alt={item.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[8px] font-medium truncate" style={{ color: textPrimary }}>
                {item?.title ?? `Song ${idx + 1}`}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const lead = previewTracks[0] ?? null;

  return (
    <div
      className="relative aspect-[16/10] w-full overflow-hidden border border-[var(--um-border-strong)] select-none"
      style={{
        backgroundColor: isDark ? '#090b0f' : '#f4f5f7',
        borderRadius: `${Math.max(6, radius)}px`,
      }}
    >
      {/* Wallpaper Backdrop */}
      {wallpaperUrl && (
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url("${wallpaperUrl}")`,
            filter: `blur(${Math.min(6, appearance.wallpaperBlur / 2)}px) brightness(${appearance.wallpaperBrightness / 100})`,
          }}
        />
      )}
      <div
        className="absolute inset-0"
        style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.22)' }}
      />

      {/* Miniature App Shell */}
      <div className="relative z-10 h-full flex">
        {/* Mini Sidebar */}
        <div
          className="w-16 shrink-0 h-full border-r p-2 flex flex-col gap-1.5"
          style={{ backgroundColor: panelBg, borderColor: borderCol }}
        >
          <div className="flex items-center gap-1 mb-1">
            <span
              className="w-3 h-3 rounded-sm shrink-0"
              style={{ backgroundColor: appearance.accentColor }}
            />
            <span className="text-[8px] font-bold truncate" style={{ color: textPrimary }}>
              UM
            </span>
          </div>
          {['Home', 'Suche', 'Bib', 'Design'].map((lbl, i) => (
            <div
              key={lbl}
              className="px-1.5 py-0.5 text-[7px] font-medium truncate"
              style={{
                borderRadius: `${Math.max(2, radius - 4)}px`,
                backgroundColor: i === 0 ? panelBg : 'transparent',
                color: i === 0 ? appearance.accentColor : textMuted,
                border: i === 0 ? `1px solid ${borderCol}` : '1px solid transparent',
              }}
            >
              {lbl}
            </div>
          ))}
        </div>

        {/* Mini Main Area */}
        <div className="flex-1 min-w-0 p-2.5 flex flex-col gap-2.5 overflow-hidden">
          {/* Transparent centered search bar (no header bar) */}
          <div className="flex justify-center">
            <div
              className="w-3/5 h-5 px-2 flex items-center gap-1 border"
              style={{
                borderColor: borderCol,
                borderRadius: `${Math.max(3, radius - 2)}px`,
                backgroundColor: 'transparent',
              }}
            >
              <Search className="w-2.5 h-2.5 shrink-0" style={{ color: textMuted }} />
              <span className="text-[7px] truncate" style={{ color: textMuted }}>
                {lang === 'de' ? 'Suchen…' : 'Search…'}
              </span>
            </div>
          </div>

          {/* Dynamic Mini Home Feed */}
          <div className="flex-1 min-h-0 overflow-hidden space-y-2">
            {layout === 'showcase' && (
              <div
                className="p-2 border flex items-center gap-2.5"
                style={{
                  backgroundColor: panelBg,
                  borderColor: borderCol,
                  borderRadius: `${radius}px`,
                }}
              >
                <div
                  className="w-10 h-10 shrink-0 overflow-hidden flex items-center justify-center"
                  style={{
                    borderRadius: `${Math.max(2, radius - 2)}px`,
                    background: `linear-gradient(135deg, ${appearance.accentColor}66, #1e293b)`,
                  }}
                >
                  {lead?.coverUrl && (
                    <img
                      src={lead.coverUrl}
                      alt={lead.title}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold truncate" style={{ color: textPrimary }}>
                    {lead?.title ?? 'Spotlight Track'}
                  </div>
                  <div className="text-[8px] truncate" style={{ color: textMuted }}>
                    {lead?.artist ?? 'Artist'}
                  </div>
                </div>
                <div
                  className="px-2 py-1 text-[7px] font-semibold text-[#090b0f] inline-flex items-center gap-0.5 shrink-0"
                  style={{
                    backgroundColor: appearance.accentColor,
                    borderRadius: `${Math.max(2, radius - 3)}px`,
                  }}
                >
                  <Play className="w-2 h-2 fill-current" />
                  <span>Play</span>
                </div>
              </div>
            )}

            {showRecent &&
              (layout === 'compact'
                ? renderMiniList(lang === 'de' ? 'Zuletzt gehört' : 'Recently Played', 0)
                : renderMiniCards(lang === 'de' ? 'Zuletzt gehört' : 'Recently Played', 0))}

            {showSearches && (
              <div className="flex items-center gap-1 overflow-hidden">
                {['After Dark', 'Blinding Lights', 'Midnight City'].map((term) => (
                  <span
                    key={term}
                    className="px-1.5 py-0.5 text-[7px] border truncate"
                    style={{
                      backgroundColor: panelBg,
                      borderColor: borderCol,
                      borderRadius: `${Math.max(2, radius - 3)}px`,
                      color: textPrimary,
                    }}
                  >
                    {term}
                  </span>
                ))}
              </div>
            )}

            {showPopular &&
              (layout === 'compact'
                ? renderMiniList(lang === 'de' ? 'Beliebte Musik' : 'Popular', 2)
                : renderMiniCards(lang === 'de' ? 'Beliebte Musik' : 'Popular', 1))}

            {(showNewReleases || showFavorites) &&
              (layout === 'grid' ? (
                showNewReleases && renderMiniCards(lang === 'de' ? 'Neu' : 'New Releases', 2)
              ) : (
                <div
                  className={`grid ${
                    showNewReleases && showFavorites ? 'grid-cols-2' : 'grid-cols-1'
                  } gap-1.5`}
                >
                  {showNewReleases && renderMiniList(lang === 'de' ? 'Neu' : 'New Releases', 1)}
                  {showFavorites && renderMiniList(lang === 'de' ? 'Favoriten' : 'Favorites', 3)}
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
