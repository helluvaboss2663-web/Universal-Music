import { Clock, History, Layout, ListPlus, Pause, Play, RefreshCw } from 'lucide-react';
import type {
  AppearanceSettings,
  HomeLayoutMode,
  Language,
  PlayedTrackEntry,
  Playlist,
  TrackItem,
} from '../types';
import { getCopy } from '../lib/i18n';
import { PLATFORM_META } from '../lib/presets';
import { CoverArt, PlatformMark } from './PlatformMark';
import { TrackRow } from './TrackRow';

interface HomeViewProps {
  lang: Language;
  appearance: AppearanceSettings;
  popular: TrackItem[];
  newReleases: TrackItem[];
  loading: boolean;
  favorites: TrackItem[];
  recentlyPlayed: PlayedTrackEntry[];
  recentSearches: string[];
  playlists: Playlist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onRefresh: () => void;
  onQuickSearch: (query: string) => void;
  onOpenRecentlyPlayed: () => void;
  onOpenDesign?: () => void;
  onPlayTrack: (track: TrackItem, queue: TrackItem[]) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onCreatePlaylistAndAdd: (name: string, track: TrackItem) => void;
  onAddToQueue?: (track: TrackItem) => void;
}

const GRID_COLS_CLASS: Record<3 | 4 | 5 | 6, string> = {
  3: 'grid-cols-2 sm:grid-cols-3',
  4: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6',
};

export function HomeView({
  lang,
  appearance,
  popular,
  newReleases,
  loading,
  favorites,
  recentlyPlayed,
  recentSearches,
  playlists,
  currentTrackId,
  isPlaying,
  onRefresh,
  onQuickSearch,
  onOpenRecentlyPlayed,
  onOpenDesign,
  onPlayTrack,
  onToggleFavorite,
  onAddToPlaylist,
  onCreatePlaylistAndAdd,
  onAddToQueue,
}: HomeViewProps) {
  const t = getCopy(lang);
  const favIds = new Set(favorites.map((f) => f.id));
  const recentTracks = recentlyPlayed.map((entry) => entry.track);

  const layout: HomeLayoutMode = appearance.homeLayout || 'editorial';
  const columns: 3 | 4 | 5 | 6 =
    appearance.homeColumns === 3 ||
    appearance.homeColumns === 4 ||
    appearance.homeColumns === 5 ||
    appearance.homeColumns === 6
      ? appearance.homeColumns
      : 5;

  const showRecent = appearance.homeShowRecentlyPlayed !== false;
  const showSearches = appearance.homeShowRecentSearches !== false;
  const showPopular = appearance.homeShowPopular !== false;
  const showNewReleases = appearance.homeShowNewReleases !== false;
  const showFavorites = appearance.homeShowFavorites !== false;

  const gridClass = GRID_COLS_CLASS[columns];

  const spotlightTrack = recentTracks[0] ?? popular[0] ?? newReleases[0] ?? favorites[0] ?? null;
  const spotlightQueue =
    recentTracks[0] ? recentTracks : popular[0] ? popular : newReleases[0] ? newReleases : favorites;
  const spotlightIsFromRecent = Boolean(recentTracks[0]);

  const anySectionVisible =
    (showRecent && recentTracks.length > 0) ||
    (showSearches && recentSearches.length > 0) ||
    showPopular ||
    showNewReleases ||
    showFavorites;

  const renderCardGrid = (tracks: TrackItem[], queueList: TrackItem[], keyPrefix: string) => (
    <div className={`grid ${gridClass} gap-4`}>
      {tracks.slice(0, columns).map((track) => {
        const active = currentTrackId === track.id;
        return (
          <div
            key={`${keyPrefix}-${track.id}`}
            className="group um-glass um-radius p-3 flex flex-col gap-3 um-hover-surface"
          >
            <button
              type="button"
              onClick={() => onPlayTrack(track, queueList)}
              className="relative aspect-square w-full overflow-hidden um-radius-sm um-accent-ring"
              aria-label={active && isPlaying ? t.player.pause : t.player.play}
            >
              <CoverArt src={track.coverUrl} alt={track.title} sizeClass="w-full h-full" />
              <span
                className={`absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full um-accent-bg text-[#090b0f] flex items-center justify-center shadow-lg transition-opacity ${
                  active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {active && isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </span>
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate text-[var(--um-text-primary)]">
                {track.title}
              </div>
              <div className="text-xs text-[var(--um-text-secondary)] truncate mt-0.5">
                {track.artist}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--um-text-muted)] mt-1">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <PlatformMark platform={track.platform} size={12} />
                  <span className="truncate">
                    {PLATFORM_META[track.platform]?.shortLabel ?? track.platform}
                  </span>
                </span>
                {onAddToQueue && track.type === 'song' && (
                  <button
                    type="button"
                    onClick={() => onAddToQueue(track)}
                    className="p-1 um-radius-sm text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface shrink-0 transition-colors"
                    title={t.search.addToQueue}
                    aria-label={t.search.addToQueue}
                  >
                    <ListPlus className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  const renderRowPanel = (
    title: string,
    tracks: TrackItem[],
    emptyText: string,
    limit = 6,
    headerAction?: React.ReactNode,
  ) => (
    <section className="um-glass um-radius p-5 space-y-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="text-lg font-semibold text-[var(--um-text-primary)]">{title}</h2>
        {headerAction}
      </div>
      {tracks.length === 0 ? (
        <p className="text-sm text-[var(--um-text-secondary)] px-1 py-8 text-center">
          {emptyText}
        </p>
      ) : (
        <div className="divide-y divide-[var(--um-border)]">
          {tracks.slice(0, limit).map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={currentTrackId === track.id}
              isPlaying={isPlaying}
              isFavorite={favIds.has(track.id)}
              playlists={playlists}
              lang={lang}
              onPlay={(tr) => onPlayTrack(tr, tracks)}
              onToggleFavorite={onToggleFavorite}
              onAddToPlaylist={onAddToPlaylist}
              onCreatePlaylistAndAdd={onCreatePlaylistAndAdd}
              onAddToQueue={onAddToQueue}
            />
          ))}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-8 pb-8">
      {/* Showcase Hero Spotlight */}
      {layout === 'showcase' && spotlightTrack && (
        <section className="um-glass um-radius p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5">
          <button
            type="button"
            onClick={() => onPlayTrack(spotlightTrack, spotlightQueue)}
            className="group relative w-28 h-28 sm:w-36 sm:h-36 shrink-0 overflow-hidden um-radius-sm um-accent-ring"
            aria-label={
              currentTrackId === spotlightTrack.id && isPlaying ? t.player.pause : t.player.play
            }
          >
            <CoverArt
              src={spotlightTrack.coverUrl}
              alt={spotlightTrack.title}
              sizeClass="w-full h-full"
            />
            <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <span className="w-11 h-11 rounded-full um-accent-bg text-[#090b0f] flex items-center justify-center shadow-lg">
                {currentTrackId === spotlightTrack.id && isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </span>
            </span>
          </button>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2 text-xs text-[var(--um-text-muted)]">
              <PlatformMark platform={spotlightTrack.platform} size={13} />
              <span>{PLATFORM_META[spotlightTrack.platform]?.label ?? spotlightTrack.platform}</span>
              <span aria-hidden="true">·</span>
              <span>
                {spotlightIsFromRecent
                  ? t.home.recentlyPlayed
                  : lang === 'de'
                    ? 'Empfohlen'
                    : 'Featured'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)] truncate">
              {spotlightTrack.title}
            </h1>
            <p className="text-sm text-[var(--um-text-secondary)] truncate">
              {spotlightTrack.artist}
              {spotlightTrack.album ? ` · ${spotlightTrack.album}` : ''}
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onPlayTrack(spotlightTrack, spotlightQueue)}
                className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 transition-all um-accent-ring"
              >
                {currentTrackId === spotlightTrack.id && isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                <span>
                  {currentTrackId === spotlightTrack.id && isPlaying
                    ? t.player.pause
                    : t.player.play}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(spotlightTrack)}
                className="px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface um-accent-ring"
              >
                {favIds.has(spotlightTrack.id) ? t.search.removeFavorite : t.search.addFavorite}
              </button>
              {onAddToQueue && spotlightTrack.type === 'song' && (
                <button
                  type="button"
                  onClick={() => onAddToQueue(spotlightTrack)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface um-accent-ring"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>{t.search.addToQueue}</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Recently Played Songs */}
      {showRecent && recentTracks.length > 0 && (
        layout === 'compact' ? (
          renderRowPanel(
            t.home.recentlyPlayed,
            recentTracks,
            t.library.emptyRecentlyPlayed,
            6,
            <button
              type="button"
              onClick={onOpenRecentlyPlayed}
              className="px-2.5 py-1 um-radius-sm text-xs font-medium text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap"
            >
              {t.home.viewAll}
            </button>,
          )
        ) : (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold text-[var(--um-text-primary)] flex items-center gap-2">
                <History className="w-4 h-4 text-[var(--um-text-muted)]" />
                <span>{t.home.recentlyPlayed}</span>
              </h2>
              <button
                type="button"
                onClick={onOpenRecentlyPlayed}
                className="px-3 py-1.5 um-radius-sm text-xs font-medium text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap um-accent-ring"
              >
                {t.home.viewAll}
              </button>
            </div>
            {renderCardGrid(recentTracks, recentTracks, 'recent')}
          </section>
        )
      )}

      {/* Recent Searches */}
      {showSearches && recentSearches.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[var(--um-text-primary)] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[var(--um-text-muted)]" />
            <span>{t.home.recentSearches}</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            {recentSearches.slice(0, 8).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onQuickSearch(item)}
                className="um-glass px-3.5 py-2 um-radius-sm text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap um-accent-ring"
              >
                {item}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Popular Music */}
      {showPopular && (
        layout === 'compact' ? (
          renderRowPanel(
            t.home.popular,
            popular,
            lang === 'de'
              ? 'Keine Empfehlungen für die aktuell aktivierten Plattformen verfügbar.'
              : 'No recommendations available for the currently enabled platforms.',
            6,
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 um-radius-sm text-xs font-medium text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t.home.refresh}</span>
            </button>,
          )
        ) : (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-xl font-semibold text-[var(--um-text-primary)]">
                {t.home.popular}
              </h2>
              <button
                type="button"
                onClick={onRefresh}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm text-xs font-medium text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap um-accent-ring"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>{t.home.refresh}</span>
              </button>
            </div>

            {loading && popular.length === 0 ? (
              <div className={`grid ${gridClass} gap-4`}>
                {Array.from({ length: columns }).map((_, i) => (
                  <div
                    key={i}
                    className="um-glass um-radius p-3 space-y-3 animate-pulse"
                  >
                    <div className="aspect-square w-full um-radius-sm bg-white/10" />
                    <div className="h-3.5 w-3/4 rounded bg-white/10" />
                    <div className="h-3 w-1/2 rounded bg-white/10" />
                  </div>
                ))}
              </div>
            ) : popular.length === 0 ? (
              <div className="um-glass um-radius p-6 text-center text-sm text-[var(--um-text-secondary)]">
                {lang === 'de'
                  ? 'Keine Empfehlungen für die aktuell aktivierten Plattformen verfügbar. Aktiviere Apple Music oder Deezer unter Einstellungen → Connected Platforms für Live-Charts.'
                  : 'No recommendations available for the currently enabled platforms. Enable Apple Music or Deezer in Settings → Connected Platforms for live charts.'}
              </div>
            ) : (
              renderCardGrid(popular, popular, 'popular')
            )}
          </section>
        )
      )}

      {/* New Releases & Favorites */}
      {(showNewReleases || showFavorites) && (
        layout === 'grid' ? (
          <div className="space-y-8">
            {showNewReleases && (
              <section className="space-y-4">
                <h2 className="text-xl font-semibold text-[var(--um-text-primary)]">
                  {t.home.newReleases}
                </h2>
                {newReleases.length === 0 ? (
                  <div className="um-glass um-radius p-6 text-center text-sm text-[var(--um-text-secondary)]">
                    {lang === 'de'
                      ? 'Keine Neuerscheinungen für die aktiven Plattformen verfügbar.'
                      : 'No new releases available for the active platforms.'}
                  </div>
                ) : (
                  renderCardGrid(newReleases, newReleases, 'new')
                )}
              </section>
            )}
            {showFavorites && (
              <section className="space-y-4">
                <h2 className="text-xl font-semibold text-[var(--um-text-primary)]">
                  {t.home.favorites}
                </h2>
                {favorites.length === 0 ? (
                  <div className="um-glass um-radius p-6 text-center text-sm text-[var(--um-text-secondary)]">
                    {t.home.noFavorites}
                  </div>
                ) : (
                  renderCardGrid(favorites, favorites, 'fav')
                )}
              </section>
            )}
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 ${
              showNewReleases && showFavorites ? 'xl:grid-cols-2' : ''
            } gap-6 items-start`}
          >
            {showNewReleases &&
              renderRowPanel(
                t.home.newReleases,
                newReleases,
                lang === 'de'
                  ? 'Keine Neuerscheinungen für die aktiven Plattformen verfügbar.'
                  : 'No new releases available for the active platforms.',
              )}
            {showFavorites &&
              renderRowPanel(t.home.favorites, favorites, t.home.noFavorites)}
          </div>
        )
      )}

      {!anySectionVisible && (
        <section className="um-glass um-radius p-8 text-center space-y-3 max-w-md mx-auto">
          <Layout className="w-7 h-7 mx-auto um-accent-text" />
          <h2 className="text-base font-semibold text-[var(--um-text-primary)]">
            {lang === 'de'
              ? 'Alle Home-Bereiche ausgeblendet'
              : 'All Home sections hidden'}
          </h2>
          <p className="text-sm text-[var(--um-text-secondary)]">
            {lang === 'de'
              ? 'Aktiviere im Design-Tab die gewünschten Bereiche für deinen Home-Feed.'
              : 'Enable sections for your Home feed in the Design tab.'}
          </p>
          {onOpenDesign && (
            <button
              type="button"
              onClick={onOpenDesign}
              className="px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110"
            >
              {t.nav.appearance}
            </button>
          )}
        </section>
      )}
    </div>
  );
}
