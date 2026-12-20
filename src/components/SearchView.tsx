import {
  Bookmark,
  Check,
  ExternalLink,
  Layers,
  Loader2,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  Language,
  MusicPlatformId,
  Playlist,
  SearchResponse,
  SearchType,
  TrackItem,
} from '../types';
import { getCopy } from '../lib/i18n';
import { ALL_PLATFORM_IDS, PLATFORM_META } from '../lib/presets';
import { safeExternalUrl } from '../lib/utils';
import { PlatformMark } from './PlatformMark';
import { TrackRow } from './TrackRow';

interface SearchViewProps {
  lang: Language;
  query: string;
  searchType: SearchType;
  loading: boolean;
  error: string | null;
  response: SearchResponse | null;
  recentSearches: string[];
  favorites: TrackItem[];
  playlists: Playlist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  onQueryChange: (q: string) => void;
  onTypeChange: (t: SearchType) => void;
  onSearch: (q?: string, t?: SearchType, recordHistory?: boolean) => void;
  onSaveSearch: (q: string, t: SearchType, count: number) => void;
  onClearHistory: () => void;
  onPlayTrack: (track: TrackItem, queue: TrackItem[]) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onCreatePlaylistAndAdd: (name: string, track: TrackItem) => void;
  onAddToQueue?: (track: TrackItem) => void;
  onNavigateAccounts: () => void;
}

export function SearchView({
  lang,
  query,
  searchType,
  loading,
  error,
  response,
  recentSearches,
  favorites,
  playlists,
  currentTrackId,
  isPlaying,
  enabledPlatforms,
  onQueryChange,
  onTypeChange,
  onSearch,
  onSaveSearch,
  onClearHistory,
  onPlayTrack,
  onToggleFavorite,
  onAddToPlaylist,
  onCreatePlaylistAndAdd,
  onAddToQueue,
  onNavigateAccounts,
}: SearchViewProps) {
  const t = getCopy(lang);
  const activePlatformList = ALL_PLATFORM_IDS.filter(
    (p) => p !== 'deezer' && enabledPlatforms[p],
  );
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<MusicPlatformId>>(
    () => new Set(ALL_PLATFORM_IDS.filter((p) => p !== 'deezer')),
  );
  const [groupDuplicates, setGroupDuplicates] = useState(true);
  const [justSaved, setJustSaved] = useState(false);
  const lastLiveQueryRef = useRef<string>(response?.query ?? '');
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    if (trimmed === lastLiveQueryRef.current) return;
    if (activePlatformList.length === 0) return;

    const timer = window.setTimeout(() => {
      lastLiveQueryRef.current = trimmed;
      onSearchRef.current(trimmed, searchType, false);
    }, 180);

    return () => window.clearTimeout(timer);
  }, [query, searchType, activePlatformList.length]);

  const favIds = new Set(favorites.map((f) => f.id));

  const effectiveSelectedList = activePlatformList.filter((p) =>
    selectedPlatforms.has(p),
  );
  const effectiveSelected = new Set(
    effectiveSelectedList.length > 0 ? effectiveSelectedList : activePlatformList,
  );

  const togglePlatform = (p: MusicPlatformId) => {
    setSelectedPlatforms((prev) => {
      const currentActive = activePlatformList.filter((id) => prev.has(id));
      const base =
        currentActive.length > 0 ? new Set(currentActive) : new Set(activePlatformList);
      if (base.has(p)) {
        if (base.size > 1) base.delete(p);
      } else {
        base.add(p);
      }
      return base;
    });
  };

  const handleSave = () => {
    if (!response) return;
    onSaveSearch(response.query, response.type, response.items.length);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const filteredOutcomes = (response?.outcomes ?? []).filter(
    (o) => enabledPlatforms[o.platform],
  );
  const filteredGrouped = (response?.grouped ?? [])
    .map((g) => ({
      ...g,
      platforms: g.platforms.filter((p) => effectiveSelected.has(p.platform)),
    }))
    .filter((g) => g.platforms.length > 0);
  const filteredFlat = (response?.items ?? []).filter((item) =>
    effectiveSelected.has(item.platform),
  );

  const queueForFlat = filteredFlat;
  const queueForGrouped = filteredGrouped.map(
    (g) => g.platforms.find((p) => p.previewUrl) || g.platforms[0],
  );

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Big Central Search Bar */}
      <section className="um-glass um-radius p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)]">
            {t.search.title}
          </h1>
          <p className="text-sm text-[var(--um-text-secondary)]">
            {t.search.subtitle}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(query, searchType);
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-[var(--um-text-muted)] pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t.search.placeholder}
              className="w-full h-12 pl-12 pr-4 um-radius-sm bg-black/25 dark:bg-black/40 border border-[var(--um-border-strong)] text-base text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)] transition-colors"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="h-12 px-6 um-radius-sm um-accent-bg text-[#090b0f] text-sm font-semibold hover:brightness-110 transition-all disabled:opacity-45 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 um-accent-ring"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>{t.search.submit}</span>
          </button>
        </form>

        {/* Controls Row: Search Type + Platform Filter + Dedup Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented search type */}
            <div className="inline-flex items-center p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)]">
              {(
                [
                  { id: 'song', label: t.search.typeAll },
                  { id: 'album', label: t.search.typeAlbum },
                  { id: 'artist', label: t.search.typeArtist },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onTypeChange(opt.id);
                    if (query.trim()) onSearch(query, opt.id);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
                    searchType === opt.id
                      ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] shadow-sm'
                      : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Platform filter buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              {activePlatformList.map((pid) => {
                const active = effectiveSelected.has(pid);
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => togglePlatform(pid)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium um-radius-sm border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
                      active
                        ? 'border-[var(--um-border-strong)] bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                        : 'border-transparent text-[var(--um-text-muted)] opacity-60 hover:opacity-100'
                    }`}
                  >
                    <PlatformMark platform={pid} size={13} />
                    <span>{PLATFORM_META[pid].shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setGroupDuplicates((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium um-radius-sm border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
                groupDuplicates
                  ? 'border-[var(--um-accent)]/60 text-[var(--um-text-primary)] bg-[var(--um-panel-hover)]'
                  : 'border-[var(--um-border)] text-[var(--um-text-secondary)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{t.search.groupDuplicates}</span>
            </button>

            {response && (
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium um-radius-sm border border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap shrink-0 um-accent-ring"
              >
                {justSaved ? (
                  <Check className="w-3.5 h-3.5 um-accent-text" />
                ) : (
                  <Bookmark className="w-3.5 h-3.5" />
                )}
                <span>{justSaved ? t.search.savedSearchDone : t.search.saveSearch}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Recent Searches when idle */}
      {!response && !loading && recentSearches.length > 0 && (
        <section className="um-glass um-radius p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-[var(--um-text-secondary)]">
              {t.home.recentSearches}
            </h2>
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1 text-xs text-[var(--um-text-muted)] hover:text-rose-400 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.search.clearHistory}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentSearches.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  onQueryChange(item);
                  onSearch(item, searchType);
                }}
                className="px-3 py-1.5 um-radius-sm text-xs border border-[var(--um-border)] text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap"
              >
                {item}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Compact Platform Outcomes Strip */}
      {response && filteredOutcomes.length > 0 && (
        <section className="flex flex-wrap items-center gap-1.5">
          {filteredOutcomes.map((outcome) => {
            const meta = PLATFORM_META[outcome.platform];
            const safeFallback = safeExternalUrl(outcome.fallbackSearchUrl);
            const isOk = outcome.status === 'ok';
            return (
              <div
                key={outcome.platform}
                title={outcome.message || meta.label}
                className="um-glass um-radius-sm px-2.5 py-1 inline-flex items-center gap-1.5 text-[11px]"
              >
                <PlatformMark platform={outcome.platform} size={11} />
                <span className="font-medium text-[var(--um-text-secondary)]">
                  {meta.shortLabel}
                </span>
                <span
                  className={`font-mono-num text-[10px] ${
                    isOk ? 'um-accent-text font-semibold' : 'text-[var(--um-text-muted)]'
                  }`}
                >
                  {isOk
                    ? outcome.count
                    : outcome.status === 'auth_required'
                      ? 'OAuth'
                      : 'Extern'}
                </span>
                {!isOk &&
                  outcome.platform !== 'apple-music' &&
                  outcome.platform !== 'deezer' &&
                  (outcome.status === 'auth_required' || outcome.status === 'unconfigured') && (
                    <button
                      type="button"
                      onClick={onNavigateAccounts}
                      className="text-[10px] text-[var(--um-accent)] hover:underline font-medium ml-0.5"
                    >
                      {t.accounts.connect}
                    </button>
                  )}
                {safeFallback && (
                  <a
                    href={safeFallback}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t.search.directSearch}
                    aria-label={`${meta.label}: ${t.search.directSearch}`}
                    className="text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] ml-0.5"
                  >
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Compact inline explanation when Spotify blocks search (e.g. Dev Mode / non-Premium / allowlist) */}
      {response &&
        filteredOutcomes
          .filter(
            (o) =>
              o.platform === 'spotify' &&
              o.status !== 'ok' &&
              Boolean(o.message),
          )
          .map((o) => (
            <div
              key={`notice-${o.platform}`}
              className="um-glass um-radius-sm px-3.5 py-2.5 text-xs text-amber-300 border border-amber-500/30 flex items-center justify-between gap-3"
            >
              <span>{o.message}</span>
            </div>
          ))}

      {/* Error Message */}
      {error && (
        <div
          role="alert"
          className="um-glass um-radius p-4 text-sm text-rose-400 border border-rose-500/30"
        >
          {error}
        </div>
      )}

      {/* Results List */}
      <section className="um-glass um-radius p-4 sm:p-5">
        {activePlatformList.length === 0 ? (
          <div className="py-12 text-center space-y-3 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-[var(--um-text-primary)]">
              {lang === 'de'
                ? 'Keine Musikplattformen aktiviert'
                : 'No music platforms enabled'}
            </h2>
            <p className="text-sm text-[var(--um-text-secondary)]">
              {lang === 'de'
                ? 'Aktiviere mindestens einen Dienst unter Connected Platforms, um Ergebnisse anzuzeigen.'
                : 'Enable at least one service in Connected Platforms to view results.'}
            </p>
            <button
              type="button"
              onClick={onNavigateAccounts}
              className="px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110"
            >
              Connected Platforms
            </button>
          </div>
        ) : loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-[var(--um-text-secondary)]">
            <Loader2 className="w-6 h-6 animate-spin um-accent-text" />
            <span className="text-sm">{t.search.searching}</span>
          </div>
        ) : !response ? (
          <div className="py-12 text-center space-y-4 max-w-lg mx-auto">
            <div className="space-y-1.5">
              <h2 className="text-lg font-semibold text-[var(--um-text-primary)]">
                {t.search.emptyTitle}
              </h2>
              <p className="text-sm text-[var(--um-text-secondary)]">
                {t.search.emptyDesc}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {[
                'After Dark – Mr.Kitty',
                'The Weeknd Blinding Lights',
                'Daft Punk Instant Crush',
                'M83 Midnight City',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => {
                    lastLiveQueryRef.current = suggestion;
                    onQueryChange(suggestion);
                    onSearch(suggestion, searchType, true);
                  }}
                  className="px-3 py-1.5 um-radius-sm text-xs font-medium border border-[var(--um-border)] text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (groupDuplicates ? filteredGrouped.length : filteredFlat.length) === 0 ? (
          <div className="py-14 text-center text-sm text-[var(--um-text-secondary)]">
            {t.search.noResults}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-2 text-xs text-[var(--um-text-muted)]">
              <span>
                {t.search.resultsCount(
                  groupDuplicates ? filteredGrouped.length : filteredFlat.length,
                )}
              </span>
              <span className="hidden sm:inline">{t.search.availableOn}</span>
            </div>
            <div className="divide-y divide-[var(--um-border)]">
              {groupDuplicates
                ? filteredGrouped.map((group) => {
                    const primary =
                      group.platforms.find((p) => p.previewUrl) || group.platforms[0];
                    return (
                      <TrackRow
                        key={group.groupKey}
                        track={primary}
                        grouped={group}
                        isActive={group.platforms.some((p) => p.id === currentTrackId)}
                        isPlaying={isPlaying}
                        isFavorite={group.platforms.some((p) => favIds.has(p.id))}
                        playlists={playlists}
                        lang={lang}
                        onPlay={(tr) => onPlayTrack(tr, queueForGrouped)}
                        onToggleFavorite={onToggleFavorite}
                        onAddToPlaylist={onAddToPlaylist}
                        onCreatePlaylistAndAdd={onCreatePlaylistAndAdd}
                        onAddToQueue={onAddToQueue}
                      />
                    );
                  })
                : filteredFlat.map((item) => (
                    <TrackRow
                      key={item.id}
                      track={item}
                      isActive={currentTrackId === item.id}
                      isPlaying={isPlaying}
                      isFavorite={favIds.has(item.id)}
                      playlists={playlists}
                      lang={lang}
                      onPlay={(tr) => onPlayTrack(tr, queueForFlat)}
                      onToggleFavorite={onToggleFavorite}
                      onAddToPlaylist={onAddToPlaylist}
                      onCreatePlaylistAndAdd={onCreatePlaylistAndAdd}
                      onAddToQueue={onAddToQueue}
                    />
                  ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
