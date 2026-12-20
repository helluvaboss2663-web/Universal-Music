import {
  ExternalLink,
  Loader2,
  Mic2,
  Music2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiLyricsSyncResponse,
  Language,
  LyricLine,
  LyricWord,
  LyricsResponse,
  TrackItem,
} from '../types';
import { CoverArt } from './PlatformMark';

interface LyricsDrawerProps {
  track: TrackItem | null;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackMode: 'spotify-sdk' | 'soundcloud' | 'youtube' | 'preview' | null;
  getPreciseTimeMs: () => number;
  lang: Language;
  onSeek: (timeSec: number) => void;
  onClose: () => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function findLineIndexAtTime(lines: LyricLine[], timeMs: number): number {
  let foundIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const start = lines[i].startMs;
    if (typeof start === 'number' && timeMs >= start) {
      foundIdx = i;
    } else if (typeof start === 'number' && start > timeMs) {
      break;
    }
  }
  return foundIdx;
}

function renderLiquidSyncedWord(
  word: LyricWord,
  wordIdx: number,
  nextWordStart: number | undefined,
  lineEndMs: number | null,
  effectiveTimeMs: number,
  linePhase: 'upcoming' | 'active' | 'past',
  isSynced: boolean,
) {
  const safeWordText = word.text ?? '';
  const match = safeWordText.match(/^(\S+)(\s*)$/);
  const core = match ? match[1] : safeWordText;
  const trailingSpace = match ? match[2] : '';

  if (!isSynced) {
    return (
      <span key={`${wordIdx}-${word.startMs}`} className="inline">
        <span className="inline-block whitespace-nowrap">{core}</span>
        {trailingSpace}
      </span>
    );
  }

  let progress = 0;
  if (linePhase === 'past') {
    progress = 1;
  } else if (linePhase === 'active') {
    const fallbackSpan = Math.max(280, core.length * 165);
    const wordStart = word.startMs;
    const rawEnd =
      typeof word.endMs === 'number'
        ? word.endMs
        : typeof nextWordStart === 'number'
          ? nextWordStart
          : lineEndMs ?? wordStart + fallbackSpan;
    const wordEnd = Math.max(wordStart + 180, rawEnd);
    progress = clamp((effectiveTimeMs - wordStart) / (wordEnd - wordStart), 0, 1);
  }

  const isCurrentlySinging = linePhase === 'active' && progress > 0 && progress < 1;
  const isCompleted = linePhase === 'active' && progress >= 1;

  // Always render with identical bg-clip-text gradient pipeline across upcoming/active/past
  // so transitioning between lines never swaps paint modes or flashes abruptly.
  const leadPct = progress * 124 - 12; // -12% -> 112%
  const solidEnd = progress <= 0 ? 0 : progress >= 1 ? 100 : clamp(leadPct - 12, 0, 100);
  const fadeEnd = progress <= 0 ? 0 : progress >= 1 ? 100 : clamp(leadPct + 12, 0, 100);

  return (
    <span key={`${wordIdx}-${word.startMs}`} className="inline">
      <span
        className={`inline-block whitespace-nowrap bg-clip-text text-transparent transition-[transform,filter] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          isCurrentlySinging
            ? '-translate-y-[1.5px] drop-shadow-[0_0_14px_rgba(255,255,255,0.45)]'
            : isCompleted
              ? '-translate-y-[0.5px] drop-shadow-[0_0_8px_rgba(255,255,255,0.2)]'
              : 'translate-y-0'
        }`}
        style={{
          backgroundImage: `linear-gradient(90deg, #ffffff 0%, #ffffff ${solidEnd.toFixed(1)}%, rgba(255,255,255,0.5) ${fadeEnd.toFixed(1)}%, rgba(255,255,255,0.5) 100%)`,
        }}
      >
        {core}
      </span>
      {trailingSpace}
    </span>
  );
}

function WaitingDots({
  visible,
  progress,
}: {
  visible: boolean;
  progress: number;
}) {
  const safeProgress = clamp(progress, 0, 1);

  return (
    <div
      aria-hidden="true"
      className={`overflow-hidden transition-[height,opacity,padding,transform] duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] origin-left ${
        visible
          ? 'h-9 opacity-100 py-1.5 scale-100'
          : 'h-0 opacity-0 py-0 scale-90 pointer-events-none'
      }`}
    >
      <div className="flex items-center gap-2.5 pl-1 h-6">
        {[0, 1, 2].map((dotIdx) => {
          // Each dot lights up consecutively across its third of the instrumental break:
          // Dot 0: 0.00 -> 0.333, Dot 1: 0.333 -> 0.666, Dot 2: 0.666 -> 1.00 (pure white right as vocals enter!)
          const segStart = dotIdx / 3;
          const segEnd = (dotIdx + 1) / 3;
          const localRaw = clamp((safeProgress - segStart) / (segEnd - segStart), 0, 1);
          // Smooth Apple Music ease curve for luminosity & breathing scale
          const eased = localRaw * localRaw * (3 - 2 * localRaw);
          const isCurrentlyFilling = safeProgress >= segStart && safeProgress < segEnd;
          const opacity = 0.22 + eased * 0.78;
          const scale = 0.8 + eased * 0.26 + (isCurrentlyFilling ? Math.sin(localRaw * Math.PI) * 0.08 : 0);
          const glowOpacity = Math.max(0, eased - 0.15) * 0.75;

          return (
            <span
              key={dotIdx}
              style={{
                opacity,
                transform: `scale(${scale.toFixed(3)})`,
                boxShadow:
                  glowOpacity > 0.02
                    ? `0 0 ${(6 + eased * 10).toFixed(1)}px rgba(255,255,255,${glowOpacity.toFixed(3)})`
                    : 'none',
              }}
              className="w-3 h-3 rounded-full bg-white will-change-[transform,opacity]"
            />
          );
        })}
      </div>
    </div>
  );
}

export function LyricsDrawer({
  track,
  currentTime,
  duration,
  isPlaying,
  playbackMode,
  getPreciseTimeMs,
  lang,
  onSeek,
  onClose,
}: LyricsDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lyricsData, setLyricsData] = useState<LyricsResponse | null>(null);
  const [manualScrolling, setManualScrolling] = useState(false);
  const [preciseTimeMs, setPreciseTimeMs] = useState(() => currentTime * 1000);
  const [syncOffsetMs, setSyncOffsetMs] = useState(0);
  const [showSyncControls, setShowSyncControls] = useState(false);
  const [aiSyncing, setAiSyncing] = useState(false);
  const [aiResult, setAiResult] = useState<AiLyricsSyncResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const manualScrollingRef = useRef(false);
  const manualTimerRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(performance.now());
  const floatScrollRef = useRef<number>(0);
  const scrollVelocityRef = useRef<number>(0);
  const syncOffsetRef = useRef<number>(0);

  useEffect(() => {
    manualScrollingRef.current = manualScrolling;
  }, [manualScrolling]);

  useEffect(() => {
    syncOffsetRef.current = syncOffsetMs;
  }, [syncOffsetMs]);

  // Keep paused/seeked playback position reflected immediately
  useEffect(() => {
    if (!isPlaying) {
      setPreciseTimeMs(currentTime * 1000);
    }
  }, [currentTime, isPlaying]);

  // Reset sync offset, AI feedback, and lyrics viewport cleanly when switching songs
  useEffect(() => {
    setSyncOffsetMs(0);
    syncOffsetRef.current = 0;
    setAiResult(null);
    setAiError(null);
    setAiSyncing(false);
    setManualScrolling(false);
    manualScrollingRef.current = false;
    floatScrollRef.current = 0;
    scrollVelocityRef.current = 0;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [track?.id]);

  // Fetch synced lyrics whenever track changes
  useEffect(() => {
    if (!track) {
      setLyricsData(null);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const url = new URL('/api/lyrics', window.location.origin);
    url.searchParams.set('title', track.title);
    url.searchParams.set('artist', track.artist);
    if (track.album) url.searchParams.set('album', track.album);
    if (track.durationMs) url.searchParams.set('durationMs', String(track.durationMs));

    fetch(url.toString(), { signal: controller.signal })
      .then(async (resp) => {
        if (!resp.ok) throw new Error('Lyrics konnten nicht geladen werden');
        return (await resp.json()) as LyricsResponse;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          lineRefs.current = [];
          setLyricsData(data);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Fehler beim Laden der Lyrics');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [track]);

  const handleRunAiSync = useCallback(async () => {
    if (!track || aiSyncing) return;
    setAiSyncing(true);
    setAiError(null);
    setAiResult(null);
    try {
      const resp = await fetch('/api/lyrics/ai-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: track.title,
          artist: track.artist,
          album: track.album,
          durationMs: track.durationMs,
          previewUrl: track.previewUrl ?? null,
          currentCandidateId: lyricsData?.candidateId,
          currentLines: lyricsData?.lines ?? [],
          currentTimeSec: currentTime,
          currentOffsetMs: syncOffsetRef.current,
        }),
      });
      const payload = (await resp.json()) as AiLyricsSyncResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(payload.error || 'KI-Sync fehlgeschlagen.');
      }
      setAiResult(payload);
      if (payload.updatedLyrics) {
        lineRefs.current = [];
        setLyricsData(payload.updatedLyrics);
        setSyncOffsetMs(0);
        syncOffsetRef.current = 0;
      }
      if (payload.recommendedOffsetMs !== 0) {
        setSyncOffsetMs((prev) => {
          const next = Math.max(-15000, Math.min(15000, prev + payload.recommendedOffsetMs));
          syncOffsetRef.current = next;
          return next;
        });
      }
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'KI-Sync konnte nicht ausgeführt werden.',
      );
    } finally {
      setAiSyncing(false);
    }
  }, [aiSyncing, currentTime, lyricsData, track]);

  const isSynced =
    lyricsData?.syncMode === 'word' || lyricsData?.syncMode === 'line';
  const effectiveTimeMs = Math.max(0, preciseTimeMs + syncOffsetMs);

  const rawLineIndex = useMemo(() => {
    if (!lyricsData || !isSynced) return -1;
    return findLineIndexAtTime(lyricsData.lines, effectiveTimeMs);
  }, [effectiveTimeMs, isSynced, lyricsData]);

  // Detect instrumental/vocal pauses between lines and compute exact 0..1 progress
  // so the 3 Apple Music-style dots brighten left-to-right and reach pure white
  // right as the singer enters the next line.
  const { activeIndex, waitingAfterIndex, isIntroWaiting, waitingProgress } = useMemo(() => {
    if (!lyricsData || !isSynced || lyricsData.lines.length === 0) {
      return {
        activeIndex: -1,
        waitingAfterIndex: -2,
        isIntroWaiting: false,
        waitingProgress: 0,
      };
    }
    const lines = lyricsData.lines;
    const firstStart = lines[0]?.startMs ?? 0;

    if (rawLineIndex === -1) {
      const introActive = effectiveTimeMs < firstStart && firstStart > 1600;
      const introProgress = introActive
        ? clamp(effectiveTimeMs / Math.max(400, firstStart), 0, 1)
        : 0;
      return {
        activeIndex: -1,
        waitingAfterIndex: -1,
        isIntroWaiting: introActive,
        waitingProgress: introProgress,
      };
    }

    const cur = lines[rawLineIndex];
    const next = lines[rawLineIndex + 1];
    const lineFinishedAt =
      typeof cur?.endMs === 'number'
        ? cur.endMs
        : cur?.words && cur.words.length > 0
          ? cur.words[cur.words.length - 1].endMs ?? cur.words[cur.words.length - 1].startMs + 600
          : null;

    if (
      lineFinishedAt !== null &&
      typeof next?.startMs === 'number' &&
      next.startMs - lineFinishedAt > 1800 &&
      effectiveTimeMs > lineFinishedAt + 280 &&
      effectiveTimeMs < next.startMs - 80
    ) {
      const winStart = lineFinishedAt + 280;
      const winEnd = next.startMs;
      const breakProgress = clamp(
        (effectiveTimeMs - winStart) / Math.max(400, winEnd - winStart),
        0,
        1,
      );
      return {
        activeIndex: -1,
        waitingAfterIndex: rawLineIndex,
        isIntroWaiting: false,
        waitingProgress: breakProgress,
      };
    }

    return {
      activeIndex: rawLineIndex,
      waitingAfterIndex: -2,
      isIntroWaiting: false,
      waitingProgress: 0,
    };
  }, [effectiveTimeMs, isSynced, lyricsData, rawLineIndex]);

  // Continuous 60fps loop: updates precise audio clock & drives critically-damped
  // spring scroll physics directly from live clock (+340ms scroll anticipation so
  // the next line glides into place right before the singer starts again).
  useEffect(() => {
    setPreciseTimeMs(getPreciseTimeMs());
    if (!isPlaying && !isSynced) return;

    lastFrameRef.current = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const dtMs = Math.min(34, Math.max(4, now - lastFrameRef.current));
      const dtSec = dtMs / 1000;
      lastFrameRef.current = now;

      const liveMs = Math.max(0, getPreciseTimeMs() + syncOffsetRef.current);
      if (isPlaying) {
        setPreciseTimeMs(Math.max(0, liveMs - syncOffsetRef.current));
      }

      const container = scrollContainerRef.current;
      if (container && isSynced && !manualScrollingRef.current && lyricsData?.lines.length) {
        const lines = lyricsData.lines;
        // Look ~340ms ahead for scrolling so lines glide smoothly into position before beat 1
        let scrollIdx = findLineIndexAtTime(lines, liveMs + 340);
        if (scrollIdx >= 0) {
          const cur = lines[scrollIdx];
          const next = lines[scrollIdx + 1];
          const curEnd = cur?.endMs ?? null;
          // During a long pause (>2.2s), glide smoothly to the upcoming line ~700ms before singing resumes
          if (
            curEnd !== null &&
            typeof next?.startMs === 'number' &&
            next.startMs - curEnd > 2200 &&
            liveMs > curEnd + 500 &&
            liveMs + 750 >= next.startMs
          ) {
            scrollIdx = scrollIdx + 1;
          }
        }

        let targetEl = scrollIdx >= 0 ? lineRefs.current[scrollIdx] : null;
        if (!targetEl && scrollIdx >= 0) {
          for (let probe = scrollIdx + 1; probe < lines.length; probe += 1) {
            if (lineRefs.current[probe]) {
              targetEl = lineRefs.current[probe];
              break;
            }
          }
        }
        if (targetEl) {
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
          const targetTop = clamp(
            targetEl.offsetTop - container.clientHeight * 0.32,
            0,
            maxScroll,
          );
          const diff = targetTop - floatScrollRef.current;
          if (Math.abs(diff) > 0.25 || Math.abs(scrollVelocityRef.current) > 0.5) {
            const stiffness = 42;
            const damping = 13.0; // zeta ≈ 1.0 -> silky ~750ms Apple Music glide
            const accel = stiffness * diff - damping * scrollVelocityRef.current;
            scrollVelocityRef.current += accel * dtSec;
            floatScrollRef.current = clamp(
              floatScrollRef.current + scrollVelocityRef.current * dtSec,
              0,
              maxScroll,
            );
            container.scrollTop = floatScrollRef.current;
          } else {
            scrollVelocityRef.current = 0;
          }
        }
      } else {
        scrollVelocityRef.current = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, isSynced, getPreciseTimeMs, lyricsData]);

  const handleUserScroll = useCallback(() => {
    if (!isSynced) return;
    if (scrollContainerRef.current) {
      floatScrollRef.current = scrollContainerRef.current.scrollTop;
    }
    scrollVelocityRef.current = 0;
    setManualScrolling(true);
    manualScrollingRef.current = true;
    if (manualTimerRef.current !== null) {
      window.clearTimeout(manualTimerRef.current);
    }
    manualTimerRef.current = window.setTimeout(() => {
      if (scrollContainerRef.current) {
        floatScrollRef.current = scrollContainerRef.current.scrollTop;
      }
      scrollVelocityRef.current = 0;
      setManualScrolling(false);
      manualScrollingRef.current = false;
    }, 4500);
  }, [isSynced]);

  const handleSnapToCurrent = () => {
    if (scrollContainerRef.current) {
      floatScrollRef.current = scrollContainerRef.current.scrollTop;
    }
    scrollVelocityRef.current = 0;
    setManualScrolling(false);
    manualScrollingRef.current = false;
  };

  useEffect(() => {
    return () => {
      if (manualTimerRef.current !== null) {
        window.clearTimeout(manualTimerRef.current);
      }
    };
  }, []);

  const canSeekToLine = (line: LyricLine) => {
    if (typeof line.startMs !== 'number' || !playbackMode) return false;
    const capSec = duration > 0 ? duration : 30;
    return line.startMs / 1000 <= capSec;
  };

  const renderLineContent = (
    line: LyricLine,
    linePhase: 'upcoming' | 'active' | 'past',
  ) => {
    if (line.words && line.words.length > 0) {
      return (
        <span className="inline">
          {line.words.map((word, wIdx) =>
            renderLiquidSyncedWord(
              word,
              wIdx,
              line.words?.[wIdx + 1]?.startMs,
              line.endMs,
              effectiveTimeMs,
              linePhase,
              isSynced,
            ),
          )}
        </span>
      );
    }

    return <span>{line.text}</span>;
  };

  // Anchor distance smoothly even during vocal breaks (activeIndex === -1 while waitingAfterIndex >= 0)
  const focusAnchorIdx = activeIndex >= 0 ? activeIndex : waitingAfterIndex;

  return (
    <aside
      aria-label="Lyrics"
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[400px] lg:static lg:z-20 lg:w-[390px] xl:w-[430px] shrink-0 flex flex-col overflow-hidden border-l border-[var(--um-border)] bg-[#0a0c13]/95 backdrop-blur-2xl text-white shadow-2xl"
    >
      {/* Dynamic Apple Music-style ambient cover backdrop */}
      {track?.coverUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div
            className={`w-full h-full bg-cover bg-center scale-150 blur-3xl transition-opacity duration-1000 ${
              isPlaying ? 'opacity-35' : 'opacity-20'
            }`}
            style={{ backgroundImage: `url("${track.coverUrl}")` }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/65 via-[#090b12]/78 to-black/85" />
        </div>
      )}

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between gap-2 px-5 py-4 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          {track ? (
            <CoverArt src={track.coverUrl} alt={track.title} sizeClass="w-10 h-10" />
          ) : (
            <div className="w-10 h-10 um-radius-sm bg-white/10 flex items-center justify-center shrink-0">
              <Mic2 className="w-4 h-4 text-white/60" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate text-white">
              {track?.title || 'Lyrics'}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-white/60 truncate">
              <span className="truncate">{track?.artist || 'Universal Music'}</span>
              {lyricsData?.found && (
                <>
                  <span aria-hidden="true" className="opacity-45">·</span>
                  <span className="inline-flex items-center gap-1 shrink-0 text-[11px] um-accent-text">
                    <Sparkles className="w-3 h-3" />
                    <span>
                      {lyricsData.syncMode === 'word'
                        ? lang === 'de'
                          ? 'Apple-Sync'
                          : 'Live Sync'
                        : lyricsData.syncMode === 'line'
                          ? lang === 'de'
                            ? 'Zeit-Sync'
                            : 'Synced'
                          : 'Text'}
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {track && !loading && (
            <button
              type="button"
              onClick={() => void handleRunAiSync()}
              disabled={aiSyncing}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors disabled:opacity-55"
              title={
                lang === 'de'
                  ? 'Lyrics per KI live prüfen & Takt kalibrieren'
                  : 'Verify lyrics & calibrate sync with AI'
              }
            >
              {aiSyncing ? (
                <Loader2 className="w-3 h-3 animate-spin um-accent-text" />
              ) : (
                <Sparkles className="w-3 h-3 um-accent-text" />
              )}
              <span>{aiSyncing ? (lang === 'de' ? 'Prüfe…' : 'Checking…') : 'KI-Sync'}</span>
            </button>
          )}
          {isSynced && (
            <button
              type="button"
              onClick={() => setShowSyncControls((v) => !v)}
              className={`p-2 rounded-lg transition-colors ${
                showSyncControls || syncOffsetMs !== 0
                  ? 'bg-white/15 um-accent-text'
                  : 'text-white/65 hover:text-white hover:bg-white/10'
              }`}
              title={lang === 'de' ? 'Takt-Feinabgleich (±ms)' : 'Sync offset (±ms)'}
              aria-label={lang === 'de' ? 'Takt-Feinabgleich' : 'Sync offset'}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
          {lyricsData?.geniusUrl && (
            <a
              href={lyricsData.geniusUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-[11px] font-medium text-white/80 hover:text-white transition-colors"
              title="Genius"
            >
              <span>Genius</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
            aria-label={lang === 'de' ? 'Lyrics schließen' : 'Close lyrics'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live AI Lyrics Verification & Sync Feedback Strip */}
      {(aiResult || aiError) && (
        <div
          className={`relative z-10 px-5 py-2.5 border-b border-white/10 text-[11px] flex items-start justify-between gap-3 ${
            aiError
              ? 'bg-rose-500/15 text-rose-200'
              : aiResult?.matchesAudio
                ? 'bg-emerald-500/12 text-emerald-200'
                : 'bg-amber-500/15 text-amber-200'
          }`}
        >
          <div className="space-y-0.5 min-w-0">
            {aiError ? (
              <p className="leading-snug">{aiError}</p>
            ) : aiResult ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>
                    {aiResult.matchesAudio
                      ? lang === 'de'
                        ? `Lyrics stimmen (${aiResult.confidence}%)`
                        : `Lyrics verified (${aiResult.confidence}%)`
                      : lang === 'de'
                        ? 'Abweichung erkannt'
                        : 'Mismatch detected'}
                  </span>
                  {aiResult.usedAudio && (
                    <span className="opacity-75 font-normal">· Audio geprüft</span>
                  )}
                  {aiResult.updatedLyrics && (
                    <span className="opacity-90 font-normal">· Version getauscht</span>
                  )}
                  {aiResult.recommendedOffsetMs !== 0 && (
                    <span className="font-mono-num opacity-95">
                      · Offset{' '}
                      {aiResult.recommendedOffsetMs > 0
                        ? `+${aiResult.recommendedOffsetMs}`
                        : aiResult.recommendedOffsetMs}
                      ms
                    </span>
                  )}
                </div>
                <p className="text-white/80 leading-snug">{aiResult.explanation}</p>
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              setAiResult(null);
              setAiError(null);
            }}
            className="p-0.5 rounded hover:bg-white/10 text-white/60 hover:text-white shrink-0"
            aria-label={lang === 'de' ? 'Hinweis schließen' : 'Dismiss'}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Optional compact Latency / Offset calibration strip */}
      {isSynced && showSyncControls && (
        <div className="relative z-10 px-5 py-2.5 border-b border-white/10 bg-black/30 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-white/60 shrink-0">
            {lang === 'de' ? 'Sync-Offset:' : 'Sync offset:'}{' '}
            <strong className="font-mono-num text-white">
              {syncOffsetMs >= 0 ? `+${syncOffsetMs}` : syncOffsetMs} ms
            </strong>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSyncOffsetMs((v) => v - 500)}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-mono-num text-white/85"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={() => setSyncOffsetMs((v) => v - 100)}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-mono-num text-white/85"
            >
              -0.1s
            </button>
            <button
              type="button"
              onClick={() => setSyncOffsetMs(0)}
              className="p-1 rounded bg-white/10 hover:bg-white/20 text-white/75"
              title="Reset"
              aria-label="Reset sync"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setSyncOffsetMs((v) => v + 100)}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-mono-num text-white/85"
            >
              +0.1s
            </button>
            <button
              type="button"
              onClick={() => setSyncOffsetMs((v) => v + 500)}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-mono-num text-white/85"
            >
              +0.5s
            </button>
          </div>
        </div>
      )}

      {/* Main animated lyrics scroll viewport (RAF spring owns scrollTop) */}
      <div
        ref={scrollContainerRef}
        onWheel={handleUserScroll}
        onTouchMove={handleUserScroll}
        className="relative z-10 flex-1 min-h-0 overflow-y-auto um-scroll px-6 py-10"
      >
        {!track ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-white/60">
            <Mic2 className="w-10 h-10 opacity-40" />
            <p className="text-sm max-w-[240px]">
              {lang === 'de'
                ? 'Starte einen Song, um animierte Lyrics anzuzeigen.'
                : 'Play a song to view animated lyrics.'}
            </p>
          </div>
        ) : loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-white/70">
            <Loader2 className="w-7 h-7 animate-spin um-accent-text" />
            <span className="text-xs tracking-wide uppercase text-white/50">
              {lang === 'de' ? 'Lade Songtext…' : 'Loading lyrics…'}
            </span>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-white/70 px-4">
            <Music2 className="w-9 h-9 opacity-45" />
            <p className="text-sm">{error}</p>
          </div>
        ) : lyricsData?.instrumental ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-white/75">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-white/80 animate-pulse" />
              <span className="w-2.5 h-2.5 rounded-full bg-white/80 animate-pulse [animation-delay:220ms]" />
              <span className="w-2.5 h-2.5 rounded-full bg-white/80 animate-pulse [animation-delay:440ms]" />
            </div>
            <p className="text-base font-semibold">
              {lang === 'de' ? 'Instrumental-Titel' : 'Instrumental track'}
            </p>
          </div>
        ) : !lyricsData?.found || lyricsData.lines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-4 text-white/70 px-4">
            <Mic2 className="w-9 h-9 opacity-40" />
            <p className="text-sm leading-relaxed">
              {lang === 'de'
                ? 'Für diesen Song konnten keine direkten Lyrics geladen werden.'
                : 'No direct lyrics found for this track.'}
            </p>
            {lyricsData?.geniusUrl && (
              <a
                href={lyricsData.geniusUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110"
              >
                <span>
                  {lang === 'de' ? 'Auf Genius suchen' : 'Search on Genius'}
                </span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : (
          <div className="relative space-y-6 pb-36 pt-2">
            {/* Intro waiting dots before line 0 */}
            <WaitingDots visible={isIntroWaiting} progress={waitingProgress} />

            {lyricsData.lines.map((line, idx) => {
              const safeText = (line.text ?? '').trim();
              const isSectionHeader = /^\[.*\]$/.test(safeText);
              const isActive = isSynced && idx === activeIndex;
              const isPast =
                isSynced &&
                ((activeIndex >= 0 && idx < activeIndex) ||
                  (activeIndex === -1 && waitingAfterIndex >= 0 && idx <= waitingAfterIndex));

              // Anticipation pre-focus: gently brighten & unblur the next line 280ms before singing resumes
              const isPreFocused =
                isSynced &&
                !isActive &&
                !isPast &&
                typeof line.startMs === 'number' &&
                effectiveTimeMs + 280 >= line.startMs &&
                idx === rawLineIndex + 1;

              const linePhase: 'upcoming' | 'active' | 'past' = isActive
                ? 'active'
                : isPast
                  ? 'past'
                  : 'upcoming';

              const dist =
                isSynced && focusAnchorIdx >= 0 ? Math.abs(idx - focusAnchorIdx) : idx + 1;
              const seekable = canSeekToLine(line);
              const showInlineBreakDots = isSynced && waitingAfterIndex === idx;

              if (isSectionHeader) {
                return (
                  <div
                    key={`${idx}-${safeText}`}
                    className="pt-3 text-[11px] font-semibold uppercase tracking-widest text-white/40"
                  >
                    {safeText.replace(/^\[|\]$/g, '')}
                  </div>
                );
              }

              let lineStyleClass = 'opacity-85 blur-0 scale-100';
              if (isSynced) {
                if (isActive) {
                  lineStyleClass = 'opacity-100 scale-[1.03] blur-0';
                } else if (isPreFocused) {
                  lineStyleClass = 'opacity-90 scale-[1.01] blur-0';
                } else if (isPast) {
                  lineStyleClass =
                    dist === 1
                      ? 'opacity-[0.36] blur-[0.55px] scale-100 hover:opacity-90 hover:blur-0'
                      : 'opacity-[0.22] blur-[1.25px] scale-[0.985] hover:opacity-85 hover:blur-0';
                } else if (dist === 1) {
                  lineStyleClass =
                    'opacity-[0.72] blur-[0.3px] scale-100 hover:opacity-95 hover:blur-0';
                } else if (dist === 2) {
                  lineStyleClass =
                    'opacity-[0.52] blur-[0.85px] scale-[0.99] hover:opacity-90 hover:blur-0';
                } else {
                  lineStyleClass =
                    'opacity-[0.34] blur-[1.4px] scale-[0.98] hover:opacity-85 hover:blur-0';
                }
              }

              return (
                <div key={`${idx}-${line.startMs ?? 'p'}`} className="space-y-4">
                  <button
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    type="button"
                    disabled={!seekable}
                    onClick={() => {
                      if (seekable && typeof line.startMs === 'number') {
                        onSeek(line.startMs / 1000);
                      }
                    }}
                    className={`block w-full text-left font-display text-xl sm:text-[22px] font-bold leading-[1.38] tracking-tight origin-left transition-[transform,opacity,filter] duration-[780ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${lineStyleClass} ${
                      seekable ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    {renderLineContent(line, linePhase)}
                  </button>
                  <WaitingDots
                    visible={showInlineBreakDots}
                    progress={showInlineBreakDots ? waitingProgress : 0}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating Re-sync pill when user manually scrolled away */}
      {isSynced && manualScrolling && focusAnchorIdx >= 0 && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20">
          <button
            type="button"
            onClick={handleSnapToCurrent}
            className="px-3.5 py-1.5 rounded-full um-accent-bg text-[#090b0f] text-xs font-semibold shadow-xl hover:brightness-110 transition-transform active:scale-95"
          >
            {lang === 'de' ? 'Zurück zum Takt' : 'Resync lyrics'}
          </button>
        </div>
      )}

      {/* Subtle footer note */}
      {playbackMode === 'preview' && isSynced && (
        <div className="relative z-10 px-5 py-2.5 border-t border-white/10 text-[11px] text-white/50 flex items-center justify-between gap-2">
          <span>
            {lang === 'de'
              ? '30s-Vorschau – für komplettes Lied Spotify Premium nutzen'
              : '30s preview – use Spotify Premium for full track'}
          </span>
        </div>
      )}
    </aside>
  );
}
