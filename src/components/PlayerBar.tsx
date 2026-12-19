import {
  ExternalLink,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useState } from 'react';
import type { Language, RepeatMode, TrackItem } from '../types';
import { getCopy } from '../lib/i18n';
import { PLATFORM_META } from '../lib/presets';
import { formatDuration, formatSeconds, safeExternalUrl } from '../lib/utils';
import { CoverArt, PlatformMark } from './PlatformMark';

interface PlayerBarProps {
  currentTrack: TrackItem | null;
  isPlaying: boolean;
  loadingAudio: boolean;
  canControlPlayback: boolean;
  playbackMode: 'spotify-sdk' | 'soundcloud' | 'youtube' | 'preview' | null;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  audioError: string | null;
  isFavorite: boolean;
  canSkipPrev: boolean;
  canSkipNext: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  lyricsOpen: boolean;
  queueOpen: boolean;
  queueUpcomingCount: number;
  showYoutubeVideo: boolean;
  lang: Language;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (val: number) => void;
  onToggleMute: () => void;
  onToggleFavorite: () => void;
  onToggleLyrics: () => void;
  onToggleQueue: () => void;
  onToggleYoutubeVideo: () => void;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  loadingAudio,
  canControlPlayback,
  playbackMode,
  currentTime,
  duration,
  volume,
  muted,
  audioError,
  isFavorite,
  canSkipPrev,
  canSkipNext,
  shuffle,
  repeatMode,
  lyricsOpen,
  queueOpen,
  queueUpcomingCount,
  showYoutubeVideo,
  lang,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleFavorite,
  onToggleLyrics,
  onToggleQueue,
  onToggleYoutubeVideo,
}: PlayerBarProps) {
  const t = getCopy(lang);
  const repeatTitle =
    repeatMode === 'one'
      ? t.player.repeatOne
      : repeatMode === 'all'
        ? t.player.repeatAll
        : t.player.repeatOff;
  const [showRemaining, setShowRemaining] = useState(true);
  const safeHref = currentTrack ? safeExternalUrl(currentTrack.externalUrl) : null;
  const platformMeta = currentTrack ? PLATFORM_META[currentTrack.platform] : null;
  const isYoutubeTrack = currentTrack?.platform === 'youtube-music';
  const fullTrackLength =
    currentTrack?.durationMs && currentTrack.durationMs > 0
      ? formatDuration(currentTrack.durationMs)
      : null;
  const effectiveDuration =
    duration > 0
      ? duration
      : (playbackMode === 'spotify-sdk' ||
            playbackMode === 'soundcloud' ||
            playbackMode === 'youtube') &&
          currentTrack?.durationMs
        ? currentTrack.durationMs / 1000
        : 30;
  const remainingSeconds = Math.max(0, effectiveDuration - currentTime);

  return (
    <footer className="um-glass-strong border-t border-[var(--um-border)] px-4 sm:px-6 h-[86px] shrink-0 flex items-center justify-between gap-4 z-30">
      {/* Left: Track Info */}
      <div className="flex items-center gap-3 min-w-0 w-[26%] sm:w-[30%]">
        {currentTrack ? (
          <>
            <CoverArt
              src={currentTrack.coverUrl}
              alt={currentTrack.title}
              sizeClass="w-12 h-12"
            />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate text-[var(--um-text-primary)]">
                {currentTrack.title}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[var(--um-text-secondary)] truncate">
                <span className="truncate">{currentTrack.artist}</span>
                {platformMeta && (
                  <>
                    <span aria-hidden="true" className="opacity-40">·</span>
                    <span className="inline-flex items-center gap-1 shrink-0 text-[var(--um-text-muted)]">
                      <PlatformMark platform={currentTrack.platform} size={12} />
                      <span className="hidden md:inline">{platformMeta.shortLabel}</span>
                    </span>
                    {playbackMode && (
                      <>
                        <span aria-hidden="true" className="hidden lg:inline opacity-40">·</span>
                        <span className="hidden lg:inline text-[11px] text-[var(--um-text-muted)] shrink-0">
                          {playbackMode === 'spotify-sdk' ||
                          playbackMode === 'soundcloud' ||
                          playbackMode === 'youtube'
                            ? lang === 'de'
                              ? 'Vollstream'
                              : 'Full stream'
                            : lang === 'de'
                              ? 'Vorschau'
                              : 'Preview'}
                        </span>
                      </>
                    )}
                  </>
                )}
              </div>
              {audioError && (
                <div className="text-[11px] text-amber-400 truncate mt-0.5">{audioError}</div>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleFavorite}
              className={`hidden sm:inline-flex p-2 um-radius-sm um-hover-surface um-accent-ring ${
                isFavorite ? 'um-accent-text' : 'text-[var(--um-text-muted)]'
              }`}
              title={isFavorite ? t.search.removeFavorite : t.search.addFavorite}
              aria-label={isFavorite ? t.search.removeFavorite : t.search.addFavorite}
            >
              <Heart className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          </>
        ) : (
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--um-text-secondary)] truncate">
              {t.player.nothingPlaying}
            </div>
            <div className="text-xs text-[var(--um-text-muted)] truncate hidden sm:block">
              {t.player.selectTrack}
            </div>
          </div>
        )}
      </div>

      {/* Center: Native Transport & Remaining Time */}
      <div className="flex flex-col items-center gap-1.5 flex-1 max-w-xl">
        <div className="flex items-center gap-2.5 sm:gap-3.5">
          <button
            type="button"
            onClick={onToggleShuffle}
            className={`relative p-2 um-radius-sm transition-colors um-hover-surface um-accent-ring ${
              shuffle
                ? 'um-accent-text'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
            title={shuffle ? t.player.shuffleOn : t.player.shuffleOff}
            aria-label={shuffle ? t.player.shuffleOn : t.player.shuffleOff}
            aria-pressed={shuffle}
          >
            <Shuffle className="w-4 h-4" />
            {shuffle && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full um-accent-bg"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onPrev}
            disabled={!canSkipPrev}
            className="p-2 um-radius-sm text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] disabled:opacity-35 um-hover-surface um-accent-ring"
            title={t.player.previous}
            aria-label={t.player.previous}
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!currentTrack || (!canControlPlayback && !loadingAudio)}
            className="w-10 h-10 rounded-full um-accent-bg text-[#090b0f] flex items-center justify-center hover:brightness-110 active:scale-95 transition-transform disabled:opacity-35 um-accent-ring"
            title={isPlaying ? t.player.pause : t.player.play}
            aria-label={isPlaying ? t.player.pause : t.player.play}
          >
            {loadingAudio ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!canSkipNext}
            className="p-2 um-radius-sm text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] disabled:opacity-35 um-hover-surface um-accent-ring"
            title={t.player.next}
            aria-label={t.player.next}
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            className={`relative p-2 um-radius-sm transition-colors um-hover-surface um-accent-ring ${
              repeatMode !== 'off'
                ? 'um-accent-text'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
            title={repeatTitle}
            aria-label={repeatTitle}
            aria-pressed={repeatMode !== 'off'}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-4 h-4" />
            ) : (
              <Repeat className="w-4 h-4" />
            )}
            {repeatMode !== 'off' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full um-accent-bg"
              />
            )}
          </button>
        </div>

        <div className="flex items-center gap-2.5 w-full">
          <span className="font-mono-num text-[11px] text-[var(--um-text-muted)] w-10 text-right shrink-0">
            {formatSeconds(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={effectiveDuration}
            step={0.1}
            value={Math.min(currentTime, effectiveDuration)}
            disabled={!currentTrack || !canControlPlayback}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Fortschritt"
            className="um-slider w-full disabled:opacity-40"
          />
          <button
            type="button"
            onClick={() => setShowRemaining((v) => !v)}
            disabled={!canControlPlayback}
            title={
              lang === 'de'
                ? showRemaining
                  ? 'Restzeit – klicken für Gesamtdauer'
                  : 'Gesamtdauer – klicken für Restzeit'
                : showRemaining
                  ? 'Remaining time – click for total duration'
                  : 'Total duration – click for remaining time'
            }
            className="font-mono-num text-[11px] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] w-12 text-left shrink-0 disabled:opacity-50"
          >
            {canControlPlayback
              ? showRemaining
                ? `-${formatSeconds(remainingSeconds)}`
                : formatSeconds(effectiveDuration)
              : fullTrackLength || '–:––'}
          </button>
        </div>
      </div>

      {/* Right: YouTube Video toggle (when YouTube track plays), Lyrics mic toggle, External open & Volume */}
      <div className="flex items-center justify-end gap-2 sm:gap-2.5 w-[26%] sm:w-[30%]">
        {isYoutubeTrack && (
          <button
            type="button"
            onClick={onToggleYoutubeVideo}
            className={`inline-flex items-center gap-1.5 px-2 py-1.5 um-radius-sm border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
              showYoutubeVideo
                ? 'border-[var(--um-accent)]/60 bg-[var(--um-accent)]/15 um-accent-text'
                : 'border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface'
            }`}
            title={showYoutubeVideo ? t.player.hideVideo : t.player.showVideo}
            aria-label={showYoutubeVideo ? t.player.hideVideo : t.player.showVideo}
            aria-pressed={showYoutubeVideo}
          >
            <Video className="w-3.5 h-3.5" />
            <span className="hidden xl:inline text-[11px] font-medium">
              {t.player.videoLabel}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleLyrics}
          className={`inline-flex items-center justify-center p-1.5 um-radius-sm border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
            lyricsOpen
              ? 'border-[var(--um-accent)]/60 bg-[var(--um-accent)]/15 um-accent-text'
              : 'border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface'
          }`}
          title={t.player.lyrics}
          aria-label={t.player.lyrics}
          aria-pressed={lyricsOpen}
        >
          <Mic2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleQueue}
          className={`inline-flex items-center justify-center gap-1 px-1.5 py-1.5 um-radius-sm border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
            queueOpen
              ? 'border-[var(--um-accent)]/60 bg-[var(--um-accent)]/15 um-accent-text'
              : 'border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface'
          }`}
          title={t.player.queue}
          aria-label={t.player.queue}
          aria-pressed={queueOpen}
        >
          <ListMusic className="w-3.5 h-3.5" />
          {queueUpcomingCount > 0 && (
            <span className="hidden xl:inline font-mono-num text-[10px] font-medium leading-none">
              {queueUpcomingCount}
            </span>
          )}
        </button>

        {safeHref && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center justify-center p-1.5 um-radius-sm text-xs text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] border border-[var(--um-border)] um-hover-surface whitespace-nowrap shrink-0 um-accent-ring"
            title={t.player.openExternal}
            aria-label={t.player.openExternal}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
        <div className="hidden md:flex items-center gap-2 w-28 lg:w-32">
          <button
            type="button"
            onClick={onToggleMute}
            className="p-1.5 um-radius-sm text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface um-accent-ring"
            title={muted || volume === 0 ? t.player.unmute : t.player.mute}
            aria-label={muted || volume === 0 ? t.player.unmute : t.player.mute}
          >
            {muted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => onVolumeChange(Number(e.target.value))}
            aria-label="Lautstärke"
            className="um-slider w-full"
          />
        </div>
      </div>
    </footer>
  );
}
