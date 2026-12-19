import { getApiOrigin } from './tauriBridge';

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '–';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatReleaseDate(dateStr: string | null | undefined, lang: 'de' | 'en'): string {
  if (!dateStr) return '–';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr.slice(0, 4);
  return parsed.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: dateStr.length >= 10 ? 'numeric' : undefined,
  });
}

export function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const TRUSTED_OAUTH_ORIGINS = new Set([
  'https://universal-music.ai.studio',
  'https://universal-music-112392693156.europe-west3.run.app',
]);

export function isTrustedOAuthOrigin(origin: string): boolean {
  return (
    origin === window.location.origin ||
    origin === getApiOrigin() ||
    TRUSTED_OAUTH_ORIGINS.has(origin)
  );
}
