import {
  Flame,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  SkipForward,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Language,
  MusicPlatformId,
  QueueRecommendationsResponse,
  SwipeEntry,
  SwipeVerdict,
  TrackItem,
} from '../types';
import { PLATFORM_META } from '../lib/presets';
import type { TasteProfileSummary, TasteSeedInput } from '../lib/tasteEngine';
import { CoverArt, PlatformMark } from './PlatformMark';

interface HateOrLoveViewProps {
  lang: Language;
  country: string;
  activePlatformIds: MusicPlatformId[];
  recentSearches: string[];
  tasteSeeds: TasteSeedInput[];
  negativeArtists: string[];
  baseExcludeKeys: string[];
  tasteSummary: TasteProfileSummary;
  swipes: Record<string, SwipeEntry>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onSwipe: (track: TrackItem, verdict: SwipeVerdict) => void;
  onUndoSwipe: (trackId: string) => void;
  onPlayTrack: (track: TrackItem, queue?: TrackItem[]) => void;
}

const SWIPE_THRESHOLD_PX = 105;

export function HateOrLoveView({
  lang,
  country,
  activePlatformIds,
  recentSearches,
  tasteSeeds,
  negativeArtists,
  baseExcludeKeys,
  tasteSummary,
  swipes,
  currentTrackId,
  isPlaying,
  onSwipe,
  onUndoSwipe,
  onPlayTrack,
}: HateOrLoveViewProps) {
  const [deck, setDeck] = useState<TrackItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoPreview, setAutoPreview] = useState(true);
  const [historyTab, setHistoryTab] = useState<'love' | 'hate'>('love');
  const [lastUndoTrack, setLastUndoTrack] = useState<TrackItem | null>(null);

  const activeCardRef = useRef<HTMLDivElement | null>(null);
  const nextCardRef = useRef<HTMLDivElement | null>(null);
  const thirdCardRef = useRef<HTMLDivElement | null>(null);
  const loveTintRef = useRef<HTMLDivElement | null>(null);
  const hateTintRef = useRef<HTMLDivElement | null>(null);
  const loveStampRef = useRef<HTMLDivElement | null>(null);
  const hateStampRef = useRef<HTMLDivElement | null>(null);
  const loveBorderRef = useRef<HTMLDivElement | null>(null);
  const hateBorderRef = useRef<HTMLDivElement | null>(null);

  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    x: 0,
    y: 0,
    lastX: 0,
    lastTime: 0,
    vx: 0,
    rafId: 0,
  });
  const fetchInFlightRef = useRef(false);
  const seenSessionIdsRef = useRef<Set<string>>(new Set());
  const exitingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const tugTimerRef = useRef<number | null>(null);
  const autoPlayedIdRef = useRef<string | null>(null);

  const swipedIds = useMemo(() => new Set(Object.keys(swipes)), [swipes]);
  const visibleDeck = useMemo(
    () => deck.filter((tr) => !swipedIds.has(tr.id)),
    [deck, swipedIds],
  );
  const activeCard = visibleDeck[0] ?? null;
  const nextCard = visibleDeck[1] ?? null;
  const thirdCard = visibleDeck[2] ?? null;

  const fetchMoreCards = useCallback(
    async (replace = false) => {
      if (fetchInFlightRef.current) return;
      fetchInFlightRef.current = true;
      setLoading(true);
      setError(null);

      try {
        const excludeCombined = Array.from(
          new Set([
            ...baseExcludeKeys,
            ...Array.from(seenSessionIdsRef.current),
            ...deck.map((d) => d.id.toLowerCase()),
          ]),
        ).slice(0, 240);

        const resp = await fetch('/api/queue/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            seeds: tasteSeeds,
            recentSearches: recentSearches.slice(0, 8),
            excludeKeys: excludeCombined,
            negativeArtists,
            platforms: activePlatformIds,
            country,
            count: 12,
          }),
        });

        if (!resp.ok) {
          throw new Error('Failed to load recommendations');
        }
        const data = (await resp.json()) as QueueRecommendationsResponse;
        const fresh = (data.tracks ?? []).filter(
          (tr) => !swipedIds.has(tr.id),
        );

        for (const tr of fresh) {
          seenSessionIdsRef.current.add(tr.id.toLowerCase());
        }

        setDeck((prev) => {
          if (replace) {
            const unique: TrackItem[] = [];
            const seen = new Set<string>();
            for (const tr of fresh) {
              if (seen.has(tr.id) || swipedIds.has(tr.id)) continue;
              seen.add(tr.id);
              unique.push(tr);
            }
            return unique;
          }
          const existing = new Set(prev.map((p) => p.id));
          return [
            ...prev.filter((p) => !swipedIds.has(p.id)),
            ...fresh.filter((tr) => !existing.has(tr.id)),
          ];
        });

        if (fresh.length === 0 && visibleDeck.length === 0) {
          setError(
            lang === 'de'
              ? 'Gerade sind keine neuen Songs übrig. Klicke auf „Neue Songs laden“.'
              : 'No fresh songs left right now. Click “Load new songs”.',
          );
        }
      } catch {
        setError(
          lang === 'de'
            ? 'Songs konnten nicht geladen werden. Bitte prüfe deine Verbindung.'
            : 'Could not load songs. Please check your connection.',
        );
      } finally {
        fetchInFlightRef.current = false;
        setLoading(false);
      }
    },
    [
      activePlatformIds,
      baseExcludeKeys,
      country,
      deck,
      lang,
      negativeArtists,
      recentSearches,
      swipedIds,
      tasteSeeds,
      visibleDeck.length,
    ],
  );

  // Initial load & automatic refill when deck runs low
  useEffect(() => {
    if (visibleDeck.length <= 3 && !fetchInFlightRef.current && !error) {
      void fetchMoreCards(visibleDeck.length === 0);
    }
  }, [visibleDeck.length, error, fetchMoreCards]);

  // Auto-play active card whenever Hate or Love opens or advances to the next card
  useEffect(() => {
    if (!autoPreview || !activeCard) return;
    if (autoPlayedIdRef.current === activeCard.id) return;
    autoPlayedIdRef.current = activeCard.id;
    if (currentTrackId === activeCard.id) return;
    onPlayTrack(activeCard, visibleDeck.slice(0, 8));
  }, [activeCard, autoPreview, currentTrackId, onPlayTrack, visibleDeck]);

  const applyCardVisuals = useCallback(
    (x: number, y: number, options?: { transition?: string; fadeActive?: boolean; forceDir?: 'left' | 'right' }) => {
      const card = activeCardRef.current;
      const clampedRot = Math.max(-16, Math.min(16, x * 0.045));
      const progress = Math.max(-1, Math.min(1, x / SWIPE_THRESHOLD_PX));
      const absP = Math.min(1, Math.abs(progress));
      const loveP = options?.forceDir === 'right' ? 1 : options?.forceDir === 'left' ? 0 : Math.max(0, progress);
      const hateP = options?.forceDir === 'left' ? 1 : options?.forceDir === 'right' ? 0 : Math.max(0, -progress);

      if (card) {
        card.style.transition = options?.transition ?? 'none';
        card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${clampedRot.toFixed(2)}deg)`;
        card.style.opacity = options?.fadeActive ? '0' : '1';
      }

      if (loveTintRef.current) {
        loveTintRef.current.style.transition = options?.transition ? 'opacity 220ms ease-out' : 'none';
        loveTintRef.current.style.opacity = loveP.toFixed(3);
      }
      if (hateTintRef.current) {
        hateTintRef.current.style.transition = options?.transition ? 'opacity 220ms ease-out' : 'none';
        hateTintRef.current.style.opacity = hateP.toFixed(3);
      }
      if (loveStampRef.current) {
        loveStampRef.current.style.transition = options?.transition ? 'opacity 180ms ease-out, transform 180ms ease-out' : 'none';
        loveStampRef.current.style.opacity = loveP.toFixed(3);
        loveStampRef.current.style.transform = `rotate(-12deg) scale(${(0.86 + loveP * 0.14).toFixed(3)})`;
      }
      if (hateStampRef.current) {
        hateStampRef.current.style.transition = options?.transition ? 'opacity 180ms ease-out, transform 180ms ease-out' : 'none';
        hateStampRef.current.style.opacity = hateP.toFixed(3);
        hateStampRef.current.style.transform = `rotate(12deg) scale(${(0.86 + hateP * 0.14).toFixed(3)})`;
      }
      if (loveBorderRef.current) {
        loveBorderRef.current.style.transition = options?.transition ? 'opacity 180ms ease-out' : 'none';
        loveBorderRef.current.style.opacity = loveP.toFixed(3);
      }
      if (hateBorderRef.current) {
        hateBorderRef.current.style.transition = options?.transition ? 'opacity 180ms ease-out' : 'none';
        hateBorderRef.current.style.opacity = hateP.toFixed(3);
      }

      // Smooth GPU-composited parallax lift for next & third cards
      const liftT = options?.transition ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease-out' : 'none';
      if (nextCardRef.current) {
        const nextY = (1 - absP) * 12;
        const nextScale = 0.955 + absP * 0.045;
        const nextOpacity = 0.72 + absP * 0.28;
        nextCardRef.current.style.transition = liftT;
        nextCardRef.current.style.transform = `translate3d(0, ${nextY.toFixed(1)}px, 0) scale(${nextScale.toFixed(4)})`;
        nextCardRef.current.style.opacity = nextOpacity.toFixed(3);
      }
      if (thirdCardRef.current) {
        const thirdY = (1 - absP) * 24;
        const thirdScale = 0.91 + absP * 0.045;
        const thirdOpacity = 0.35 + absP * 0.37;
        thirdCardRef.current.style.transition = liftT;
        thirdCardRef.current.style.transform = `translate3d(0, ${thirdY.toFixed(1)}px, 0) scale(${thirdScale.toFixed(4)})`;
        thirdCardRef.current.style.opacity = thirdOpacity.toFixed(3);
      }
    },
    [],
  );

  // Cleanly reset card visuals after the active card swaps (prevents stale exit transform)
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      applyCardVisuals(0, 0);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeCard?.id, applyCardVisuals]);

  useEffect(() => {
    return () => {
      if (tugTimerRef.current !== null) window.clearTimeout(tugTimerRef.current);
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (dragRef.current.rafId) window.cancelAnimationFrame(dragRef.current.rafId);
    };
  }, []);

  const commitSwipe = useCallback(
    (verdict: SwipeVerdict, fromButton = false) => {
      if (!activeCard || exitingRef.current) return;
      exitingRef.current = true;
      dragRef.current.active = false;
      const card = activeCard;
      const dir = verdict === 'love' ? 1 : -1;
      const flyDist = Math.max(540, Math.min(760, window.innerWidth * 0.65));
      const endX = dir * flyDist;
      const endY = Math.max(-40, Math.min(80, dragRef.current.y + 30));

      setLastUndoTrack(card);
      if (tugTimerRef.current !== null) window.clearTimeout(tugTimerRef.current);
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);

      const finishExit = (durationMs: number) => {
        applyCardVisuals(endX, endY, {
          transition: `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.max(240, Math.round(durationMs * 0.88))}ms ease-out`,
          fadeActive: true,
          forceDir: verdict === 'love' ? 'right' : 'left',
        });

        exitTimerRef.current = window.setTimeout(() => {
          exitTimerRef.current = null;
          dragRef.current.x = 0;
          dragRef.current.y = 0;
          dragRef.current.vx = 0;
          onSwipe(card, verdict);
          setDeck((prev) => prev.filter((item) => item.id !== card.id));
          exitingRef.current = false;
        }, durationMs);
      };

      if (fromButton) {
        // Phase 1 (180ms): Soft red/green wash + gentle pull left/right -> Phase 2 (470ms) = 650ms total
        applyCardVisuals(dir * 52, 6, {
          transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
          forceDir: verdict === 'love' ? 'right' : 'left',
        });
        tugTimerRef.current = window.setTimeout(() => {
          tugTimerRef.current = null;
          finishExit(470);
        }, 180);
      } else {
        // Drag release exit: smooth 650ms glide
        finishExit(650);
      }
    },
    [activeCard, applyCardVisuals, onSwipe],
  );

  const handleUndo = useCallback(() => {
    if (!lastUndoTrack || exitingRef.current) return;
    const restored = lastUndoTrack;
    setLastUndoTrack(null);
    onUndoSwipe(restored.id);
    setDeck((prev) => [restored, ...prev.filter((item) => item.id !== restored.id)]);
  }, [lastUndoTrack, onUndoSwipe]);

  // Keyboard shortcuts (ArrowLeft = dislike, ArrowRight = like, Z = undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft' && activeCard) {
        e.preventDefault();
        commitSwipe('hate', true);
      } else if (e.key === 'ArrowRight' && activeCard) {
        e.preventDefault();
        commitSwipe('love', true);
      } else if ((e.key === 'z' || e.key === 'Z') && lastUndoTrack) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, commitSwipe, handleUndo, lastUndoTrack]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeCard || exitingRef.current) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    const now = performance.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: 0,
      y: 0,
      lastX: e.clientX,
      lastTime: now,
      vx: 0,
      rafId: dragRef.current.rafId,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on unsupported devices
    }
    if (activeCardRef.current) {
      activeCardRef.current.style.cursor = 'grabbing';
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    const instantVx = (e.clientX - d.lastX) / dt;
    d.vx = d.vx * 0.45 + instantVx * 0.55;
    d.lastX = e.clientX;
    d.lastTime = now;
    d.x = e.clientX - d.startX;
    d.y = (e.clientY - d.startY) * 0.22;

    if (!d.rafId) {
      d.rafId = window.requestAnimationFrame(() => {
        d.rafId = 0;
        if (d.active) {
          applyCardVisuals(d.x, d.y);
        }
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    if (d.rafId) {
      window.cancelAnimationFrame(d.rafId);
      d.rafId = 0;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture already released
    }
    if (activeCardRef.current) {
      activeCardRef.current.style.cursor = 'grab';
    }

    const dx = e.clientX - d.startX;
    const flickRight = dx >= 50 && d.vx > 0.42;
    const flickLeft = dx <= -50 && d.vx < -0.42;

    if (dx >= SWIPE_THRESHOLD_PX || flickRight) {
      commitSwipe('love');
    } else if (dx <= -SWIPE_THRESHOLD_PX || flickLeft) {
      commitSwipe('hate');
    } else {
      d.x = 0;
      d.y = 0;
      d.vx = 0;
      applyCardVisuals(0, 0, {
        transition: 'transform 380ms cubic-bezier(0.22, 1.28, 0.36, 1)',
      });
    }
  };

  const lovedList = useMemo(
    () =>
      Object.values(swipes)
        .filter((s) => s.verdict === 'love')
        .sort((a, b) => b.swipedAt.localeCompare(a.swipedAt)),
    [swipes],
  );
  const hatedList = useMemo(
    () =>
      Object.values(swipes)
        .filter((s) => s.verdict === 'hate')
        .sort((a, b) => b.swipedAt.localeCompare(a.swipedAt)),
    [swipes],
  );
  const displayedHistory = historyTab === 'love' ? lovedList : hatedList;

  const isActivePlaying = Boolean(activeCard && currentTrackId === activeCard.id && isPlaying);

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <section className="um-glass um-radius p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Flame className="w-5 h-5 um-accent-text shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)]">
              Hate or Love
            </h1>
          </div>
          <p className="text-sm text-[var(--um-text-secondary)]">
            {lang === 'de'
              ? 'Wische nach links („I don’t like that“) oder rechts („I like that“). Die Song-Auswahl passt sich automatisch an deinen Geschmack an.'
              : 'Swipe left (“I don’t like that”) or right (“I like that”). Picks adapt automatically to your taste.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAutoPreview((prev) => {
                const next = !prev;
                if (!next) autoPlayedIdRef.current = null;
                return next;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 um-radius-sm text-xs font-medium border transition-colors um-accent-ring ${
              autoPreview
                ? 'um-accent-bg text-[#090b0f] border-transparent'
                : 'border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface'
            }`}
          >
            {autoPreview ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>
              {lang === 'de'
                ? autoPreview
                  ? 'Auto-Play: AN'
                  : 'Auto-Play: AUS'
                : autoPreview
                  ? 'Auto-Play: ON'
                  : 'Auto-Play: OFF'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              seenSessionIdsRef.current.clear();
              void fetchMoreCards(true);
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface disabled:opacity-50 um-accent-ring"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'de' ? 'Neue Songs' : 'New songs'}</span>
          </button>
        </div>
      </section>

      {/* Main Split: Swipe Stage + Taste Profile */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        {/* Card Deck Stage */}
        <section className="flex flex-col items-center gap-5">
          <div className="relative w-full max-w-[380px] h-[470px] sm:h-[500px] select-none touch-none">
            {/* Third background card */}
            {thirdCard && (
              <div
                ref={thirdCardRef}
                aria-hidden="true"
                style={{
                  transform: 'translate3d(0, 24px, 0) scale(0.91)',
                  opacity: 0.35,
                }}
                className="absolute inset-0 um-radius um-glass border border-[var(--um-border)] pointer-events-none will-change-transform origin-top"
              />
            )}

            {/* Next peeking card */}
            {nextCard && (
              <div
                ref={nextCardRef}
                key={nextCard.id}
                aria-hidden="true"
                style={{
                  transform: 'translate3d(0, 12px, 0) scale(0.955)',
                  opacity: 0.72,
                }}
                className="absolute inset-0 um-radius overflow-hidden um-glass border border-[var(--um-border)] pointer-events-none will-change-transform origin-top"
              >
                <div className="w-full h-full flex flex-col justify-end p-5 relative">
                  {nextCard.coverUrl && (
                    <img
                      src={nextCard.coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      decoding="async"
                      className="absolute inset-0 w-full h-full object-cover opacity-55"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
                  <div className="relative z-10 min-w-0">
                    <div className="text-base font-bold text-white truncate">
                      {nextCard.title}
                    </div>
                    <div className="text-xs text-zinc-300 truncate">{nextCard.artist}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Active swipeable card */}
            {activeCard ? (
              <div
                ref={activeCardRef}
                key={activeCard.id}
                role="region"
                aria-label={`${activeCard.title} – ${activeCard.artist}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{
                  transform: 'translate3d(0, 0, 0) rotate(0deg)',
                }}
                className="absolute inset-0 um-radius overflow-hidden um-glass-strong shadow-2xl cursor-grab border border-[var(--um-border-strong)] will-change-transform"
              >
                {/* Cover Artwork Backdrop */}
                {activeCard.coverUrl ? (
                  <img
                    src={activeCard.coverUrl}
                    alt={activeCard.title}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                  />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 via-zinc-900 to-black flex items-center justify-center pointer-events-none">
                    <Sparkles className="w-16 h-16 text-white/20" />
                  </div>
                )}

                {/* Gradient overlay for legible typography */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/35 to-black/25 pointer-events-none" />

                {/* GPU-composited border glows & tint flashes (zero border-color repaint) */}
                <div
                  ref={loveTintRef}
                  style={{ opacity: 0 }}
                  className="absolute inset-0 bg-emerald-500/32 pointer-events-none will-change-[opacity]"
                />
                <div
                  ref={hateTintRef}
                  style={{ opacity: 0 }}
                  className="absolute inset-0 bg-rose-500/34 pointer-events-none will-change-[opacity]"
                />
                <div
                  ref={loveBorderRef}
                  style={{ opacity: 0 }}
                  className="absolute inset-0 um-radius border-[3px] border-emerald-400 pointer-events-none will-change-[opacity]"
                />
                <div
                  ref={hateBorderRef}
                  style={{ opacity: 0 }}
                  className="absolute inset-0 um-radius border-[3px] border-rose-400 pointer-events-none will-change-[opacity]"
                />

                {/* Stamp: I LIKE THAT (no backdrop-blur for 120fps drag) */}
                <div
                  ref={loveStampRef}
                  style={{ opacity: 0, transform: 'rotate(-12deg) scale(0.86)' }}
                  className="pointer-events-none absolute top-7 left-5 px-4 py-1.5 rounded-lg border-[3px] border-emerald-400 bg-black/70 text-emerald-300 font-black tracking-wider text-xl uppercase shadow-lg will-change-[transform,opacity]"
                >
                  I like that
                </div>

                {/* Stamp: I DON'T LIKE THAT */}
                <div
                  ref={hateStampRef}
                  style={{ opacity: 0, transform: 'rotate(12deg) scale(0.86)' }}
                  className="pointer-events-none absolute top-7 right-5 px-3.5 py-1.5 rounded-lg border-[3px] border-rose-400 bg-black/70 text-rose-300 font-black tracking-wider text-lg uppercase shadow-lg will-change-[transform,opacity]"
                >
                  I don&apos;t like that
                </div>

                {/* Platform badge top-right */}
                <div className="relative z-10 flex items-center justify-between p-4 pointer-events-none">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-[11px] font-medium text-white border border-white/15">
                    <PlatformMark platform={activeCard.platform} size={12} />
                    <span>{PLATFORM_META[activeCard.platform]?.shortLabel ?? activeCard.platform}</span>
                  </span>
                </div>

                {/* Bottom info & inline play button */}
                <div className="absolute inset-x-0 bottom-0 z-10 p-5 sm:p-6 flex items-end justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight line-clamp-2">
                      {activeCard.title}
                    </h2>
                    <p className="text-sm font-medium text-zinc-200 truncate">
                      {activeCard.artist}
                    </p>
                    {activeCard.album && (
                      <p className="text-xs text-zinc-400 truncate">{activeCard.album}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(activeCard, visibleDeck.slice(0, 8))}
                    className="w-12 h-12 rounded-full um-accent-bg text-[#090b0f] flex items-center justify-center shadow-xl hover:brightness-110 transition-transform active:scale-95 shrink-0"
                    title={isActivePlaying ? 'Pause' : 'Hörprobe abspielen'}
                    aria-label={isActivePlaying ? 'Pause' : 'Hörprobe abspielen'}
                  >
                    {isActivePlaying ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="absolute inset-0 um-radius um-glass border border-[var(--um-border)] flex flex-col items-center justify-center gap-4 p-8 text-center">
                {loading ? (
                  <>
                    <Loader2 className="w-9 h-9 animate-spin um-accent-text" />
                    <p className="text-sm text-[var(--um-text-secondary)]">
                      {lang === 'de'
                        ? 'Suche passende Songs für deinen Geschmack…'
                        : 'Finding songs tailored to your taste…'}
                    </p>
                  </>
                ) : (
                  <>
                    <Flame className="w-10 h-10 text-[var(--um-text-muted)]" />
                    <p className="text-sm text-[var(--um-text-secondary)]">
                      {error ||
                        (lang === 'de'
                          ? 'Keine weiteren Songs im Stapel.'
                          : 'No more songs in the deck.')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        seenSessionIdsRef.current.clear();
                        void fetchMoreCards(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{lang === 'de' ? 'Neue Songs laden' : 'Load new songs'}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-center gap-4 sm:gap-5">
            <button
              type="button"
              onClick={() => commitSwipe('hate', true)}
              disabled={!activeCard}
              className="group flex flex-col items-center gap-1.5 disabled:opacity-35"
              title="I don't like that (←)"
              aria-label="I don't like that"
            >
              <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-rose-500/15 border-2 border-rose-500/45 text-rose-400 flex items-center justify-center group-hover:bg-rose-500 group-hover:text-white transition-all shadow-lg active:scale-95">
                <X className="w-7 h-7" />
              </span>
              <span className="text-[11px] font-medium text-rose-300 whitespace-nowrap">
                I don&apos;t like that
              </span>
            </button>

            <button
              type="button"
              onClick={handleUndo}
              disabled={!lastUndoTrack}
              className="flex flex-col items-center gap-1.5 disabled:opacity-30"
              title={lang === 'de' ? 'Letzten Swipe rückgängig (Z)' : 'Undo last swipe (Z)'}
              aria-label={lang === 'de' ? 'Rückgängig' : 'Undo'}
            >
              <span className="w-11 h-11 rounded-full um-glass border border-[var(--um-border-strong)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] flex items-center justify-center transition-all active:scale-95">
                <RotateCcw className="w-4 h-4" />
              </span>
              <span className="text-[10px] text-[var(--um-text-muted)]">
                {lang === 'de' ? 'Zurück' : 'Undo'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => commitSwipe('love', true)}
              disabled={!activeCard}
              className="group flex flex-col items-center gap-1.5 disabled:opacity-35"
              title="I like that (→)"
              aria-label="I like that"
            >
              <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-emerald-500/15 border-2 border-emerald-500/45 text-emerald-400 flex items-center justify-center group-hover:bg-emerald-500 group-hover:text-[#090b0f] transition-all shadow-lg active:scale-95">
                <Heart className="w-7 h-7 fill-current" />
              </span>
              <span className="text-[11px] font-medium text-emerald-300 whitespace-nowrap">
                I like that
              </span>
            </button>
          </div>
          <p className="text-[11px] text-[var(--um-text-muted)]">
            {lang === 'de'
              ? 'Tipp: Ziehen oder Pfeiltasten ← / → nutzen (Z = Rückgängig)'
              : 'Tip: Drag the card or use ← / → arrow keys (Z = Undo)'}
          </p>
        </section>

        {/* Taste Signals Sidebar Card */}
        <aside className="um-glass um-radius p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[var(--um-text-primary)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 um-accent-text" />
              <span>{lang === 'de' ? 'Dein Geschmacksprofil' : 'Your Taste Profile'}</span>
            </h2>
            <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
              {lang === 'de'
                ? 'Vorschläge nutzen deine Likes, Hörhäufigkeit, Skips, Playlists und Wiederholungen.'
                : 'Recommendations use your likes, plays, skips, playlists, and repeats.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--um-text-muted)]">
                <Heart className="w-3.5 h-3.5 text-emerald-400" />
                <span>Likes</span>
              </div>
              <div className="text-base font-bold font-mono-num text-[var(--um-text-primary)]">
                {tasteSummary.likesCount + tasteSummary.loveSwipesCount}
              </div>
            </div>
            <div className="p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--um-text-muted)]">
                <Play className="w-3.5 h-3.5 um-accent-text" />
                <span>{lang === 'de' ? 'Gehört' : 'Plays'}</span>
              </div>
              <div className="text-base font-bold font-mono-num text-[var(--um-text-primary)]">
                {tasteSummary.playsCount}
              </div>
            </div>
            <div className="p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--um-text-muted)]">
                <SkipForward className="w-3.5 h-3.5 text-rose-400" />
                <span>Skips</span>
              </div>
              <div className="text-base font-bold font-mono-num text-[var(--um-text-primary)]">
                {tasteSummary.skipsCount}
              </div>
            </div>
            <div className="p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--um-text-muted)]">
                <Repeat className="w-3.5 h-3.5 text-amber-400" />
                <span>{lang === 'de' ? 'Wiederholt' : 'Repeats'}</span>
              </div>
              <div className="text-base font-bold font-mono-num text-[var(--um-text-primary)]">
                {tasteSummary.repeatsCount}
              </div>
            </div>
            <div className="col-span-2 p-3 um-radius-sm bg-black/15 dark:bg-white/[0.04] border border-[var(--um-border)] flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[var(--um-text-muted)]">
                <ListMusic className="w-3.5 h-3.5 um-accent-text" />
                <span>{lang === 'de' ? 'Playlist-Songs' : 'Playlist tracks'}</span>
              </span>
              <span className="text-sm font-bold font-mono-num text-[var(--um-text-primary)]">
                {tasteSummary.playlistTracksCount}
              </span>
            </div>
          </div>

          {tasteSummary.topArtists.length > 0 && (
            <div className="space-y-2 pt-3 border-t border-[var(--um-border)]">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--um-text-muted)]">
                {lang === 'de' ? 'Top-Künstler für dich' : 'Top artists for you'}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tasteSummary.topArtists.map((artist) => (
                  <span
                    key={artist}
                    className="px-2.5 py-1 um-radius-sm bg-black/20 dark:bg-white/[0.06] border border-[var(--um-border)] text-xs text-[var(--um-text-primary)]"
                  >
                    {artist}
                  </span>
                ))}
              </div>
            </div>
          )}

          {negativeArtists.length > 0 && (
            <div className="space-y-1.5 pt-3 border-t border-[var(--um-border)]">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--um-text-muted)]">
                {lang === 'de' ? 'Ausgeblendet (Skip / Hate)' : 'Filtered out (Skip / Hate)'}
              </div>
              <p className="text-xs text-[var(--um-text-muted)] line-clamp-2">
                {negativeArtists.slice(0, 6).join(', ')}
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* Swipe History */}
      {(lovedList.length > 0 || hatedList.length > 0) && (
        <section className="um-glass um-radius p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
              {lang === 'de' ? 'Deine Entscheidungen' : 'Your Decisions'}
            </h2>
            <div className="inline-flex items-center p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)]">
              <button
                type="button"
                onClick={() => setHistoryTab('love')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium um-radius-sm transition-colors ${
                  historyTab === 'love'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                <span>I like that ({lovedList.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('hate')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium um-radius-sm transition-colors ${
                  historyTab === 'hate'
                    ? 'bg-rose-500/20 text-rose-300'
                    : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
                }`}
              >
                <ThumbsDown className="w-3.5 h-3.5" />
                <span>I don&apos;t like that ({hatedList.length})</span>
              </button>
            </div>
          </div>

          {displayedHistory.length === 0 ? (
            <p className="text-xs text-[var(--um-text-muted)] py-3">
              {lang === 'de' ? 'Noch keine Einträge in dieser Liste.' : 'No entries here yet.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {displayedHistory.slice(0, 12).map((entry) => (
                <div
                  key={entry.track.id}
                  className="flex items-center gap-3 p-2.5 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)]"
                >
                  <button
                    type="button"
                    onClick={() => onPlayTrack(entry.track)}
                    className="relative shrink-0"
                  >
                    <CoverArt
                      src={entry.track.coverUrl}
                      alt={entry.track.title}
                      sizeClass="w-11 h-11"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[var(--um-text-primary)] truncate">
                      {entry.track.title}
                    </div>
                    <div className="text-[11px] text-[var(--um-text-muted)] truncate">
                      {entry.track.artist}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUndoSwipe(entry.track.id)}
                    className="px-2.5 py-1 um-radius-sm text-[11px] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface border border-[var(--um-border)] shrink-0"
                    title={lang === 'de' ? 'Entscheidung entfernen' : 'Remove decision'}
                  >
                    {lang === 'de' ? 'Entfernen' : 'Remove'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
