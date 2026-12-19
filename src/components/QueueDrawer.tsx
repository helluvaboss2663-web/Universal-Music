import {
  ChevronDown,
  ChevronUp,
  ListMusic,
  ListPlus,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Language, MusicPlatformId, SearchResponse, TrackItem } from '../types';
import { getCopy } from '../lib/i18n';
import { PLATFORM_META } from '../lib/presets';
import { formatDuration } from '../lib/utils';
import { CoverArt, PlatformMark } from './PlatformMark';

export interface QueuedEntry {
  track: TrackItem;
  queueIndex: number;
  isAutoSuggested: boolean;
}

interface QueueDrawerProps {
  currentTrack: TrackItem | null;
  isPlaying: boolean;
  shuffle: boolean;
  upcomingEntries: QueuedEntry[];
  autoMixEnabled: boolean;
  mixing: boolean;
  tasteArtists: string[];
  country: string;
  activePlatformKey: string;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  lang: Language;
  onTogglePlay: () => void;
  onPlayQueueIndex: (queueIndex: number) => void;
  onRemoveQueueIndex: (queueIndex: number) => void;
  onMoveQueueIndex: (fromIndex: number, toIndex: number) => void;
  onClearUpcoming: () => void;
  onToggleAutoMix: () => void;
  onMixMore: () => void;
  onAddTrackToQueue: (track: TrackItem) => void;
  onClose: () => void;
}

export function QueueDrawer({
  currentTrack,
  isPlaying,
  shuffle,
  upcomingEntries,
  autoMixEnabled,
  mixing,
  tasteArtists,
  country,
  activePlatformKey,
  enabledPlatforms,
  lang,
  onTogglePlay,
  onPlayQueueIndex,
  onRemoveQueueIndex,
  onMoveQueueIndex,
  onClearUpcoming,
  onToggleAutoMix,
  onMixMore,
  onAddTrackToQueue,
  onClose,
}: QueueDrawerProps) {
  const t = getCopy(lang);
  const currentMeta = currentTrack ? PLATFORM_META[currentTrack.platform] : null;

  const [quickQuery, setQuickQuery] = useState('');
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickResults, setQuickResults] = useState<TrackItem[]>([]);

  useEffect(() => {
    const trimmed = quickQuery.trim();
    if (trimmed.length < 2 || !activePlatformKey) {
      setQuickResults([]);
      setQuickLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setQuickLoading(true);
      try {
        const url = new URL('/api/search', window.location.origin);
        url.searchParams.set('q', trimmed);
        url.searchParams.set('type', 'song');
        url.searchParams.set('country', country);
        url.searchParams.set('platforms', activePlatformKey);
        url.searchParams.set('limit', '5');
        const resp = await fetch(url.toString(), {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!resp.ok) {
          setQuickResults([]);
          return;
        }
        const data = (await resp.json()) as SearchResponse;
        const filtered = (data.items ?? [])
          .filter((item) => enabledPlatforms[item.platform] && item.type === 'song')
          .slice(0, 6);
        setQuickResults(filtered);
      } catch {
        // Ignore aborted search requests
      } finally {
        if (!controller.signal.aborted) {
          setQuickLoading(false);
        }
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [quickQuery, country, activePlatformKey, enabledPlatforms]);

  return (
    <aside
      aria-label={t.player.queue}
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[400px] lg:static lg:z-20 lg:w-[390px] xl:w-[430px] shrink-0 flex flex-col overflow-hidden border-l border-[var(--um-border)] um-glass-strong text-[var(--um-text-primary)] shadow-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--um-border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <ListMusic className="w-4 h-4 um-accent-text shrink-0" />
          <h2 className="text-sm font-semibold truncate">{t.player.queue}</h2>
          <span className="font-mono-num text-xs text-[var(--um-text-muted)] shrink-0">
            · {upcomingEntries.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-2 um-radius-sm text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface transition-colors"
          aria-label={lang === 'de' ? 'Warteschlange schließen' : 'Close queue'}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Personalized Taste Mix Controls */}
      <div className="px-5 py-3 border-b border-[var(--um-border)] space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[var(--um-text-primary)]">
              {t.player.queueAutoMix}
            </div>
            <div className="text-[11px] text-[var(--um-text-secondary)] truncate mt-0.5">
              {tasteArtists.length > 0
                ? `${t.player.queueTasteBasedOn} · ${tasteArtists.slice(0, 3).join(', ')}`
                : t.player.queueDiscoveryHint}
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={autoMixEnabled}
            onClick={onToggleAutoMix}
            className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${
              autoMixEnabled ? 'um-accent-bg' : 'bg-white/15'
            }`}
            title={t.player.queueAutoMixDesc}
            aria-label={t.player.queueAutoMix}
          >
            <span
              className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                autoMixEnabled ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <button
          type="button"
          onClick={onMixMore}
          disabled={mixing}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface transition-colors disabled:opacity-60 whitespace-nowrap"
        >
          {mixing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin um-accent-text shrink-0" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5 um-accent-text shrink-0" />
          )}
          <span>{mixing ? t.player.queueMixing : t.player.queueMixNow}</span>
        </button>

        {/* Quick Search to drop songs directly into the Queue */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--um-text-muted)] pointer-events-none" />
          <input
            type="search"
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder={
              lang === 'de'
                ? 'Song zur Warteschlange hinzufügen…'
                : 'Search song to add to queue…'
            }
            className="w-full h-8 pl-8 pr-7 um-radius-sm bg-black/20 dark:bg-black/40 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)]"
          />
          {quickQuery && (
            <button
              type="button"
              onClick={() => {
                setQuickQuery('');
                setQuickResults([]);
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]"
              aria-label={lang === 'de' ? 'Suche leeren' : 'Clear search'}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {quickQuery.trim().length >= 2 && (
          <div className="max-h-48 overflow-y-auto um-scroll divide-y divide-[var(--um-border)]/60 border border-[var(--um-border)] um-radius-sm bg-black/20 dark:bg-black/35">
            {quickLoading && quickResults.length === 0 ? (
              <div className="px-3 py-2.5 flex items-center gap-2 text-xs text-[var(--um-text-secondary)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin um-accent-text" />
                <span>{lang === 'de' ? 'Suche Songs…' : 'Searching songs…'}</span>
              </div>
            ) : quickResults.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-[var(--um-text-muted)]">
                {lang === 'de' ? 'Keine Treffer gefunden.' : 'No matches found.'}
              </div>
            ) : (
              quickResults.map((track) => (
                <div
                  key={`q-add-${track.id}`}
                  className="flex items-center gap-2.5 px-2.5 py-1.5 um-hover-surface"
                >
                  <CoverArt src={track.coverUrl} alt={track.title} sizeClass="w-8 h-8" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate text-[var(--um-text-primary)]">
                      {track.title}
                    </div>
                    <div className="flex items-center gap-1 text-[11px] text-[var(--um-text-secondary)] truncate">
                      <PlatformMark platform={track.platform} size={10} />
                      <span className="truncate">{track.artist}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAddTrackToQueue(track);
                      setQuickQuery('');
                      setQuickResults([]);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 um-radius-sm um-accent-bg text-[#090b0f] text-[11px] font-semibold hover:brightness-110 shrink-0 whitespace-nowrap"
                    title={t.search.addToQueue}
                  >
                    <ListPlus className="w-3 h-3" />
                    <span>+ Queue</span>
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Scrollable Queue Body */}
      <div className="flex-1 min-h-0 overflow-y-auto um-scroll px-4 py-4 space-y-5">
        {/* Now Playing */}
        {currentTrack && (
          <section className="space-y-2">
            <div className="px-1 text-xs font-medium text-[var(--um-text-muted)]">
              {t.player.nowPlaying}
            </div>
            <div className="flex items-center gap-3 px-2.5 py-2 um-radius-sm bg-[var(--um-panel-hover)] border border-[var(--um-accent)]/35">
              <button
                type="button"
                onClick={onTogglePlay}
                className="relative shrink-0 um-radius-sm"
                title={isPlaying ? t.player.pause : t.player.play}
                aria-label={isPlaying ? t.player.pause : t.player.play}
              >
                <CoverArt
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  sizeClass="w-10 h-10"
                />
                <span className="absolute inset-0 um-radius-sm bg-black/50 flex items-center justify-center text-white">
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-white" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                  )}
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate um-accent-text">
                  {currentTrack.title}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--um-text-secondary)] truncate mt-0.5">
                  <span className="truncate">{currentTrack.artist}</span>
                  {currentMeta && (
                    <>
                      <span aria-hidden="true" className="opacity-45">·</span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <PlatformMark platform={currentTrack.platform} size={11} />
                        <span>{currentMeta.shortLabel}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>
              {currentTrack.durationMs ? (
                <span className="font-mono-num text-[11px] text-[var(--um-text-muted)] shrink-0">
                  {formatDuration(currentTrack.durationMs)}
                </span>
              ) : null}
            </div>
          </section>
        )}

        {/* Next Up */}
        <section className="space-y-2">
          <div className="px-1 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--um-text-muted)]">
                {t.player.nextUp}
              </div>
              {shuffle && upcomingEntries.length > 1 && (
                <div className="text-[11px] text-[var(--um-text-muted)] opacity-80 truncate">
                  {t.player.queueShuffleHint}
                </div>
              )}
            </div>
            {upcomingEntries.length > 0 && (
              <button
                type="button"
                onClick={onClearUpcoming}
                className="inline-flex items-center gap-1 px-2 py-1 um-radius-sm text-[11px] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface shrink-0 whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                <span>{t.player.queueClearUpcoming}</span>
              </button>
            )}
          </div>

          {upcomingEntries.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3 border-t border-[var(--um-border)]">
              <ListMusic className="w-8 h-8 mx-auto text-[var(--um-text-muted)] opacity-45" />
              <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
                {t.player.queueEmpty}
              </p>
              <button
                type="button"
                onClick={onMixMore}
                disabled={mixing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
              >
                {mixing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{mixing ? t.player.queueMixing : t.player.queueMixNow}</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--um-border)]/50">
              {upcomingEntries.map((entry, listIdx) => {
                const { track, queueIndex, isAutoSuggested } = entry;
                const prevEntry = listIdx > 0 ? upcomingEntries[listIdx - 1] : null;
                const nextEntry =
                  listIdx < upcomingEntries.length - 1 ? upcomingEntries[listIdx + 1] : null;

                return (
                  <div
                    key={`${track.id}-${queueIndex}`}
                    className="group flex items-center gap-2.5 px-2 py-2 um-radius-sm um-hover-surface transition-colors"
                  >
                    <span className="w-4 text-right font-mono-num text-[11px] text-[var(--um-text-muted)] shrink-0">
                      {listIdx + 1}
                    </span>

                    <button
                      type="button"
                      onClick={() => onPlayQueueIndex(queueIndex)}
                      className="relative shrink-0 um-radius-sm"
                      title={t.player.play}
                      aria-label={`${t.player.play}: ${track.title}`}
                    >
                      <CoverArt
                        src={track.coverUrl}
                        alt={track.title}
                        sizeClass="w-9 h-9"
                      />
                      <span className="absolute inset-0 um-radius-sm bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                        <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayQueueIndex(queueIndex)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="text-xs font-medium truncate text-[var(--um-text-primary)]">
                        {track.title}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--um-text-secondary)] truncate mt-0.5">
                        <span className="truncate">{track.artist}</span>
                        <span aria-hidden="true" className="opacity-45">·</span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <PlatformMark platform={track.platform} size={11} />
                        </span>
                        {isAutoSuggested && (
                          <>
                            <span aria-hidden="true" className="opacity-45">·</span>
                            <span className="um-accent-text shrink-0">
                              {t.player.queueForYouTag}
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {prevEntry && (
                        <button
                          type="button"
                          onClick={() => onMoveQueueIndex(queueIndex, prevEntry.queueIndex)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 um-radius-sm text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface transition-opacity"
                          title={t.player.queueMoveUp}
                          aria-label={t.player.queueMoveUp}
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {nextEntry && (
                        <button
                          type="button"
                          onClick={() => onMoveQueueIndex(queueIndex, nextEntry.queueIndex)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 um-radius-sm text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface transition-opacity"
                          title={t.player.queueMoveDown}
                          aria-label={t.player.queueMoveDown}
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span className="font-mono-num text-[11px] text-[var(--um-text-muted)] w-9 text-right group-hover:hidden">
                        {formatDuration(track.durationMs)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveQueueIndex(queueIndex)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 um-radius-sm text-[var(--um-text-muted)] hover:text-rose-400 um-hover-surface transition-opacity"
                        title={t.player.queueRemove}
                        aria-label={t.player.queueRemove}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
