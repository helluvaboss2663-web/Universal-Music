import { ArrowRight, ListPlus, Loader2, Play, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Language, MusicPlatformId, SearchResponse, TrackItem } from '../types';
import { PLATFORM_META } from '../lib/presets';
import { CoverArt, PlatformMark } from './PlatformMark';

interface TopbarSearchProps {
  value: string;
  lang: Language;
  placeholder: string;
  country: string;
  activePlatformKey: string;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  onChange: (val: string) => void;
  onSubmitFullSearch: (query: string) => void;
  onPlayTrack: (track: TrackItem, queue: TrackItem[]) => void;
  onAddToQueue?: (track: TrackItem) => void;
}

export function TopbarSearch({
  value,
  lang,
  placeholder,
  country,
  activePlatformKey,
  enabledPlatforms,
  onChange,
  onSubmitFullSearch,
  onPlayTrack,
  onAddToQueue,
}: TopbarSearchProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<TrackItem[]>([]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const [providerCounts, setProviderCounts] = useState<Array<{ platform: MusicPlatformId; count: number }>>([]);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed.length < 2 || !activePlatformKey) {
      setSuggestions([]);
      setProviderCounts([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const url = new URL('/api/search', window.location.origin);
        url.searchParams.set('q', trimmed);
        url.searchParams.set('type', 'song');
        url.searchParams.set('country', country);
        url.searchParams.set('platforms', activePlatformKey);
        url.searchParams.set('limit', '6');
        const resp = await fetch(url.toString(), {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!resp.ok) {
          setSuggestions([]);
          setProviderCounts([]);
          return;
        }
        const data = (await resp.json()) as SearchResponse;
        const counts = (data.outcomes ?? [])
          .filter((o) => enabledPlatforms[o.platform] && o.status === 'ok' && o.count > 0)
          .map((o) => ({ platform: o.platform, count: o.count }));
        setProviderCounts(counts);

        // Interleave results round-robin across responding providers so Spotify, Apple Music,
        // Deezer, etc. are all represented right away instead of just the first provider.
        const buckets = new Map<MusicPlatformId, TrackItem[]>();
        for (const item of data.items ?? []) {
          if (!enabledPlatforms[item.platform]) continue;
          const arr = buckets.get(item.platform) ?? [];
          arr.push(item);
          buckets.set(item.platform, arr);
        }
        const orderedLists = Array.from(buckets.values());
        const interleaved: TrackItem[] = [];
        let round = 0;
        while (interleaved.length < 8) {
          let added = false;
          for (const bucket of orderedLists) {
            if (round < bucket.length) {
              interleaved.push(bucket[round]);
              added = true;
              if (interleaved.length >= 8) break;
            }
          }
          if (!added) break;
          round += 1;
        }
        setSuggestions(interleaved);
      } catch {
        // Ignore aborted or transient suggestion failures
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value, country, activePlatformKey, enabledPlatforms]);

  const showDropdown = open && value.trim().length >= 2;

  return (
    <div ref={containerRef} className="w-full max-w-xl mx-auto relative">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const q = value.trim();
          if (!q) return;
          setOpen(false);
          onSubmitFullSearch(q);
        }}
        className="relative"
      >
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--um-text-muted)] pointer-events-none" />
        <input
          type="search"
          value={value}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full h-9 pl-10 pr-4 um-radius-sm bg-transparent hover:bg-black/10 dark:hover:bg-white/[0.04] focus:bg-black/25 dark:focus:bg-black/45 backdrop-blur-md border border-[var(--um-border)] text-sm text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)] transition-colors"
        />
      </form>

      {showDropdown && (
        <div
          role="listbox"
          aria-label={lang === 'de' ? 'Suchvorschläge' : 'Search suggestions'}
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 um-glass-strong um-radius-sm border border-[var(--um-border-strong)] shadow-2xl overflow-hidden"
        >
          {!activePlatformKey ? (
            <div className="px-4 py-3 text-xs text-[var(--um-text-secondary)]">
              {lang === 'de'
                ? 'Keine Plattform aktiviert. Bitte unter Einstellungen → Connected Platforms einschalten.'
                : 'No platforms enabled. Turn one on in Settings → Connected Platforms.'}
            </div>
          ) : loading && suggestions.length === 0 ? (
            <div className="px-4 py-3 flex items-center gap-2 text-xs text-[var(--um-text-secondary)]">
              <Loader2 className="w-3.5 h-3.5 animate-spin um-accent-text" />
              <span>{lang === 'de' ? 'Suche Vorschläge…' : 'Searching suggestions…'}</span>
            </div>
          ) : suggestions.length === 0 ? (
            <div className="px-4 py-3 text-xs text-[var(--um-text-secondary)]">
              {lang === 'de'
                ? 'Keine direkten Treffer gefunden – drücke Enter für die vollständige Suche.'
                : 'No instant matches – press Enter to search all platforms.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--um-border)]">
              {suggestions.map((track) => (
                <div
                  key={track.id}
                  className="flex items-center gap-2 pr-2 hover:bg-[var(--um-panel-hover)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onPlayTrack(track, suggestions);
                      setOpen(false);
                    }}
                    className="flex-1 min-w-0 px-3 py-2 flex items-center gap-3 text-left"
                  >
                    <div className="relative shrink-0">
                      <CoverArt src={track.coverUrl} alt={track.title} sizeClass="w-9 h-9" />
                      <span className="absolute inset-0 bg-black/45 opacity-0 hover:opacity-100 flex items-center justify-center rounded transition-opacity">
                        <Play className="w-3.5 h-3.5 text-white fill-current" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[var(--um-text-primary)] truncate">
                        {track.title}
                      </div>
                      <div className="text-xs text-[var(--um-text-secondary)] truncate flex items-center gap-1.5">
                        <PlatformMark platform={track.platform} size={11} />
                        <span className="truncate">{track.artist}</span>
                        <span className="opacity-50">·</span>
                        <span className="shrink-0 opacity-75">
                          {PLATFORM_META[track.platform]?.shortLabel ?? track.platform}
                        </span>
                      </div>
                    </div>
                  </button>
                  {onAddToQueue && track.type === 'song' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToQueue(track);
                      }}
                      className="p-2 um-radius-sm text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface shrink-0 transition-colors"
                      title={lang === 'de' ? 'Zur Warteschlange' : 'Add to queue'}
                      aria-label={lang === 'de' ? 'Zur Warteschlange' : 'Add to queue'}
                    >
                      <ListPlus className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              const q = value.trim();
              if (!q) return;
              setOpen(false);
              onSubmitFullSearch(q);
            }}
            className="w-full px-3.5 py-2.5 bg-black/20 border-t border-[var(--um-border)] text-xs font-medium text-[var(--um-accent)] hover:bg-[var(--um-panel-hover)] flex items-center justify-between gap-2"
          >
            <span className="truncate flex items-center gap-2">
              <span className="truncate">
                {lang === 'de'
                  ? `Alle Ergebnisse für „${value.trim()}“ anzeigen`
                  : `Show all results for “${value.trim()}”`}
              </span>
              {providerCounts.length > 0 && (
                <span className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-mono-num text-[var(--um-text-muted)] opacity-75 shrink-0">
                  {providerCounts.map((pc) => (
                    <span key={pc.platform} className="inline-flex items-center gap-0.5">
                      <PlatformMark platform={pc.platform} size={9} />
                      <span>{pc.count}</span>
                    </span>
                  ))}
                </span>
              )}
            </span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      )}
    </div>
  );
}
