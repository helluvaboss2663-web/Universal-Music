import { Check, ExternalLink, Heart, ListPlus, Pause, Play, Plus } from 'lucide-react';
import { useState } from 'react';
import type { GroupedTrack, Language, Playlist, TrackItem } from '../types';
import { getCopy } from '../lib/i18n';
import { PLATFORM_META } from '../lib/presets';
import { formatDuration, formatReleaseDate, safeExternalUrl } from '../lib/utils';
import { CoverArt, PlatformMark } from './PlatformMark';

interface TrackRowProps {
  track: TrackItem;
  grouped?: GroupedTrack;
  isActive: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  playlists: Playlist[];
  lang: Language;
  onPlay: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onCreatePlaylistAndAdd: (name: string, track: TrackItem) => void;
  onAddToQueue?: (track: TrackItem) => void;
  onRemoveFromPlaylist?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function TrackRow({
  track,
  grouped,
  isActive,
  isPlaying,
  isFavorite,
  playlists,
  lang,
  onPlay,
  onToggleFavorite,
  onAddToPlaylist,
  onCreatePlaylistAndAdd,
  onAddToQueue,
  onRemoveFromPlaylist,
  onMoveUp,
  onMoveDown,
}: TrackRowProps) {
  const t = getCopy(lang);
  const [menuOpen, setMenuOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const playableTrack: TrackItem =
    track.previewUrl || !grouped?.playablePreviewUrl
      ? track
      : { ...track, previewUrl: grouped.playablePreviewUrl };

  const platforms = grouped ? grouped.platforms : [track];
  const safeHref = safeExternalUrl(track.externalUrl);

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlName.trim();
    if (!trimmed) return;
    onCreatePlaylistAndAdd(trimmed, track);
    setNewPlName('');
    setMenuOpen(false);
  };

  return (
    <div
      className={`group relative flex items-center gap-3.5 px-3 py-2.5 um-radius-sm um-hover-surface border transition-colors ${
        isActive
          ? 'border-[var(--um-accent)]/50 bg-[var(--um-panel-hover)]'
          : 'border-transparent'
      }`}
    >
      {/* Play / Cover trigger */}
      <button
        type="button"
        onClick={() => onPlay(playableTrack)}
        className="relative shrink-0 um-accent-ring um-radius-sm"
        title={isActive && isPlaying ? t.player.pause : t.player.play}
        aria-label={isActive && isPlaying ? t.player.pause : t.player.play}
      >
        <CoverArt
          src={track.coverUrl}
          alt={`${track.title} – ${track.artist}`}
          sizeClass="w-11 h-11"
        />
        <span
          className={`absolute inset-0 um-radius-sm bg-black/55 flex items-center justify-center text-white transition-opacity ${
            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isActive && isPlaying ? (
            <Pause className="w-4 h-4 fill-white" />
          ) : (
            <Play className="w-4 h-4 fill-white ml-0.5" />
          )}
        </span>
      </button>

      {/* Title & Artist / Album metadata (zero-pill clean inline typography) */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onPlay(playableTrack)}
            className={`text-sm font-medium truncate text-left hover:underline um-accent-ring ${
              isActive ? 'um-accent-text' : 'text-[var(--um-text-primary)]'
            }`}
          >
            {track.title}
          </button>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-[var(--um-text-secondary)] truncate mt-0.5">
          <span className="truncate">{track.artist}</span>
          <span aria-hidden="true" className="opacity-45">
            ·
          </span>
          <span className="truncate opacity-85">{track.album}</span>
          {track.releaseDate && (
            <>
              <span aria-hidden="true" className="hidden md:inline opacity-45">
                ·
              </span>
              <span className="hidden md:inline shrink-0 opacity-75">
                {formatReleaseDate(track.releaseDate, lang)}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Cross-platform availability / links */}
      <div className="hidden sm:flex items-center gap-2 shrink-0">
        {platforms.map((pItem) => {
          const href = safeExternalUrl(pItem.externalUrl);
          const meta = PLATFORM_META[pItem.platform];
          const label = meta?.label ?? pItem.platform;
          const shortLabel = meta?.shortLabel ?? pItem.platform;
          return href ? (
            <a
              key={pItem.id}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={`${label}: ${t.search.openOn}`}
              className="flex items-center gap-1.5 px-2 py-1 um-radius-sm text-xs text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] hover:bg-[var(--um-panel-hover)] transition-colors whitespace-nowrap shrink-0 um-accent-ring"
            >
              <PlatformMark platform={pItem.platform} size={14} />
              <span className="hidden lg:inline">{shortLabel}</span>
            </a>
          ) : null;
        })}
      </div>

      {/* Duration (tabular numerals) */}
      <div className="hidden sm:block w-12 text-right font-mono-num text-xs text-[var(--um-text-muted)] shrink-0">
        {formatDuration(track.durationMs)}
      </div>

      {/* Row Actions */}
      <div className="flex items-center gap-0.5 shrink-0 relative">
        {onMoveUp && (
          <button
            type="button"
            onClick={onMoveUp}
            className="hidden sm:inline-flex px-1.5 py-1 text-xs text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-radius-sm um-hover-surface"
            title={lang === 'de' ? 'Nach oben' : 'Move up'}
            aria-label={lang === 'de' ? 'Nach oben' : 'Move up'}
          >
            ↑
          </button>
        )}
        {onMoveDown && (
          <button
            type="button"
            onClick={onMoveDown}
            className="hidden sm:inline-flex px-1.5 py-1 text-xs text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-radius-sm um-hover-surface"
            title={lang === 'de' ? 'Nach unten' : 'Move down'}
            aria-label={lang === 'de' ? 'Nach unten' : 'Move down'}
          >
            ↓
          </button>
        )}

        {onAddToQueue && track.type === 'song' && (
          <button
            type="button"
            onClick={() => onAddToQueue(playableTrack)}
            className="inline-flex p-2 um-radius-sm um-hover-surface text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-accent-ring transition-colors"
            title={t.search.addToQueue}
            aria-label={t.search.addToQueue}
          >
            <ListPlus className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleFavorite(track)}
          className={`p-2 um-radius-sm um-hover-surface um-accent-ring transition-colors ${
            isFavorite
              ? 'um-accent-text'
              : 'text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
          }`}
          title={isFavorite ? t.search.removeFavorite : t.search.addFavorite}
          aria-label={isFavorite ? t.search.removeFavorite : t.search.addFavorite}
        >
          <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
        </button>

        {/* Always-available Add to Playlist popover (even when 0 playlists exist!) */}
        {!onRemoveFromPlaylist && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="p-2 um-radius-sm um-hover-surface text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-accent-ring"
              title={t.search.addToPlaylist}
              aria-label={t.search.addToPlaylist}
            >
              <Plus className="w-4 h-4" />
            </button>
            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setMenuOpen(false)}
                />
                <div className="absolute right-0 top-10 z-30 w-64 um-glass-strong um-radius-sm p-2 shadow-2xl space-y-2">
                  {onAddToQueue && track.type === 'song' && (
                    <button
                      type="button"
                      onClick={() => {
                        onAddToQueue(playableTrack);
                        setMenuOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-2 text-xs font-medium text-[var(--um-text-primary)] um-radius-sm um-hover-surface flex items-center gap-2 border-b border-[var(--um-border)] pb-2"
                    >
                      <ListPlus className="w-3.5 h-3.5 um-accent-text shrink-0" />
                      <span>{t.search.addToQueue}</span>
                    </button>
                  )}
                  <div className="px-2 pt-0.5 text-[11px] font-medium text-[var(--um-text-muted)]">
                    {t.search.addToPlaylist}
                  </div>
                  {playlists.length > 0 && (
                    <div className="max-h-44 overflow-y-auto um-scroll space-y-0.5">
                      {playlists.map((pl) => {
                        const alreadyIn = pl.tracks.some((tr) => tr.id === track.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              onAddToPlaylist(pl.id, track);
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-2 text-xs text-[var(--um-text-primary)] um-radius-sm um-hover-surface flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{pl.name}</span>
                            {alreadyIn ? (
                              <Check className="w-3.5 h-3.5 um-accent-text shrink-0" />
                            ) : (
                              <span className="font-mono-num text-[11px] text-[var(--um-text-muted)] shrink-0">
                                {pl.tracks.length}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <form
                    onSubmit={handleQuickCreate}
                    className={`flex gap-1.5 ${
                      playlists.length > 0 ? 'pt-2 border-t border-[var(--um-border)]' : ''
                    }`}
                  >
                    <input
                      type="text"
                      value={newPlName}
                      onChange={(e) => setNewPlName(e.target.value)}
                      placeholder={
                        lang === 'de' ? 'Neue Playlist…' : 'New playlist…'
                      }
                      className="flex-1 min-w-0 px-2.5 py-1.5 um-radius-sm bg-black/25 dark:bg-black/45 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={!newPlName.trim()}
                      className="px-2.5 py-1.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                    >
                      {lang === 'de' ? 'Erstellen' : 'Create'}
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        )}

        {onRemoveFromPlaylist && (
          <button
            type="button"
            onClick={onRemoveFromPlaylist}
            className="px-2 py-1 text-xs text-[var(--um-text-muted)] hover:text-rose-400 um-radius-sm um-hover-surface whitespace-nowrap"
          >
            {t.library.delete}
          </button>
        )}

        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="sm:hidden p-2 um-radius-sm um-hover-surface text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]"
            aria-label={t.search.openOn}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        )}
      </div>
    </div>
  );
}
