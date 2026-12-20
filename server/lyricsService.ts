export interface LyricWord {
  text: string;
  startMs: number;
  endMs?: number | null;
}

export interface LyricLine {
  text: string;
  startMs: number | null;
  endMs: number | null;
  words?: LyricWord[];
}

export interface LyricsResult {
  found: boolean;
  instrumental: boolean;
  syncMode: 'word' | 'line' | 'plain' | 'none';
  source: 'lrclib' | 'lyrics.ovh' | 'genius' | 'none';
  title: string;
  artist: string;
  geniusUrl: string;
  candidateId?: number;
  lines: LyricLine[];
}

export interface LrcLibItem {
  id?: number;
  name?: string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  hasWordSync?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  lyricsfile?: string | null;
}

const lyricsCache = new Map<string, { expiresAt: number; data: LyricsResult }>();

function cleanQueryPart(raw: string): string {
  return raw
    .replace(/\([^)]*(feat\.|ft\.|with|prod\.|official|video|audio|lyric|remaster|version|edit|remix)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+-\s+(remaster|live|single|radio edit|acoustic|instrumental).*$/i, '')
    .replace(/\b(feat\.|ft\.)\s+.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function unquoteYamlString(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .replace(/\\n/g, ' ');
  }
  return s;
}

function parseLyricsFileYaml(yamlText: string): LyricLine[] {
  const rawLines = yamlText.split(/\r?\n/);
  const result: LyricLine[] = [];
  let inLines = false;
  let currentLine: LyricLine | null = null;
  let currentWord: LyricWord | null = null;
  let inWords = false;

  const pushWord = () => {
    if (currentLine && currentWord && currentWord.text.length > 0) {
      if (!currentLine.words) currentLine.words = [];
      currentLine.words.push(currentWord);
    }
    currentWord = null;
  };

  const pushLine = () => {
    pushWord();
    if (currentLine && currentLine.text.trim().length > 0) {
      if (currentLine.words && currentLine.words.length > 0) {
        if (currentLine.startMs === null) {
          currentLine.startMs = currentLine.words[0].startMs;
        }
        const words = currentLine.words;
        for (let i = 0; i < words.length; i += 1) {
          if (typeof words[i].endMs === 'number') continue;
          const nextStart = words[i + 1]?.startMs;
          const coreLen = words[i].text.trim().length || 1;
          const naturalMax = Math.max(360, coreLen * 175);
          if (typeof nextStart === 'number') {
            const gap = Math.max(90, nextStart - words[i].startMs);
            words[i].endMs =
              gap > 1100 ? words[i].startMs + Math.min(gap, naturalMax) : nextStart;
          } else {
            const lineEnd = currentLine.endMs ?? words[i].startMs + naturalMax;
            const tail = Math.max(180, lineEnd - words[i].startMs);
            words[i].endMs = words[i].startMs + Math.min(tail, Math.max(550, naturalMax));
          }
        }
        if (currentLine.endMs === null) {
          currentLine.endMs = words[words.length - 1].endMs ?? words[words.length - 1].startMs + 450;
        }
      }
      result.push(currentLine);
    }
    currentLine = null;
    inWords = false;
  };

  for (const raw of rawLines) {
    if (!inLines) {
      if (raw.trim() === 'lines:') {
        inLines = true;
      }
      continue;
    }

    if (raw.startsWith('- text:')) {
      pushLine();
      currentLine = {
        text: unquoteYamlString(raw.slice('- text:'.length)),
        startMs: null,
        endMs: null,
      };
      continue;
    }

    if (!currentLine) continue;

    if (raw.startsWith('  start_ms:')) {
      const n = Number(raw.slice('  start_ms:'.length).trim());
      if (Number.isFinite(n)) currentLine.startMs = n;
    } else if (raw.startsWith('  end_ms:')) {
      const n = Number(raw.slice('  end_ms:'.length).trim());
      if (Number.isFinite(n)) currentLine.endMs = n;
    } else if (raw.startsWith('  words:')) {
      inWords = true;
    } else if (inWords && raw.startsWith('  - text:')) {
      pushWord();
      currentWord = {
        text: unquoteYamlString(raw.slice('  - text:'.length)),
        startMs: currentLine.startMs ?? 0,
        endMs: null,
      };
    } else if (inWords && currentWord && raw.startsWith('    start_ms:')) {
      const n = Number(raw.slice('    start_ms:'.length).trim());
      if (Number.isFinite(n)) currentWord.startMs = n;
    } else if (inWords && currentWord && raw.startsWith('    end_ms:')) {
      const n = Number(raw.slice('    end_ms:'.length).trim());
      if (Number.isFinite(n)) currentWord.endMs = n;
    }
  }

  pushLine();
  result.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
  return result;
}

function parseSyncedLrc(lrcText: string): LyricLine[] {
  const rawEvents: Array<{ text: string; startMs: number }> = [];
  const timeTagRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const raw of lrcText.split(/\r?\n/)) {
    const matches = Array.from(raw.matchAll(timeTagRe));
    if (matches.length === 0) continue;
    const text = raw.replace(timeTagRe, '').trim();

    for (const m of matches) {
      const mins = Number(m[1]);
      const secs = Number(m[2]);
      const fracRaw = m[3] ?? '0';
      const fracMs =
        fracRaw.length === 3
          ? Number(fracRaw)
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : Number(fracRaw) * 100;
      const startMs = mins * 60_000 + secs * 1_000 + fracMs;
      rawEvents.push({ text, startMs });
    }
  }

  rawEvents.sort((a, b) => a.startMs - b.startMs);

  const lines: LyricLine[] = [];
  for (let i = 0; i < rawEvents.length; i += 1) {
    const ev = rawEvents[i];
    if (!ev.text) continue; // Keep empty markers in rawEvents only to bound previous line's endMs!
    const start = ev.startMs;
    const nextEventStart = rawEvents[i + 1]?.startMs;
    const naturalCap = Math.max(2400, ev.text.length * 155);
    const rawEnd = typeof nextEventStart === 'number' ? nextEventStart : start + naturalCap;
    const end =
      rawEnd - start > Math.max(4800, naturalCap + 1800)
        ? start + Math.min(rawEnd - start, naturalCap)
        : rawEnd;

    const line: LyricLine = { text: ev.text, startMs: start, endMs: end };

    // Synthesize proportional word timestamps so line-synced songs still animate letter by letter
    const tokens = ev.text.match(/\S+\s*/g);
    if (tokens && tokens.length > 0 && !/^\[.*\]$/.test(ev.text)) {
      const sungWindow = Math.min(Math.max(400, end - start), Math.max(1200, ev.text.length * 140));
      const totalChars = tokens.reduce((acc, tk) => acc + Math.max(1, tk.trim().length), 0);
      let cursor = start;
      line.words = tokens.map((tk) => {
        const wLen = Math.max(1, tk.trim().length);
        const wDur = (wLen / totalChars) * sungWindow;
        const wStart = Math.round(cursor);
        cursor += wDur;
        return {
          text: tk,
          startMs: wStart,
          endMs: Math.round(cursor),
        };
      });
    }
    lines.push(line);
  }
  return lines;
}

function parsePlainLyrics(plainText: string): LyricLine[] {
  return plainText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((text) => ({ text, startMs: null, endMs: null }));
}

async function resolveGeniusUrl(title: string, artist: string): Promise<string> {
  const fallback = `https://genius.com/search?q=${encodeURIComponent(`${artist} ${title}`.trim())}`;
  const token = process.env['GENIUS_ACCESS_TOKEN'];
  if (!token) return fallback;

  try {
    const resp = await fetch(
      `https://api.genius.com/search?q=${encodeURIComponent(`${artist} ${title}`)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!resp.ok) return fallback;
    const data = (await resp.json()) as {
      response?: { hits?: Array<{ result?: { url?: string } }> };
    };
    const hitUrl = data.response?.hits?.[0]?.result?.url;
    if (hitUrl && hitUrl.startsWith('https://genius.com/')) {
      return hitUrl;
    }
  } catch {
    // Fallback to Genius search URL cleanly
  }
  return fallback;
}

const VERSION_MODIFIERS = [
  'remix',
  'sped up',
  'slowed',
  'reverb',
  'nightcore',
  'live',
  'acoustic',
  'karaoke',
  'cover',
  'instrumental',
  'tribute',
  '8d audio',
];

function scoreCandidate(
  item: LrcLibItem,
  targetTitle: string,
  targetArtist: string,
  targetDurationSec?: number,
  targetAlbum?: string,
): number {
  const rawTitle = (item.trackName || item.name || '').toLowerCase();
  const rawArtist = (item.artistName || '').toLowerCase();
  const t = cleanQueryPart(rawTitle).toLowerCase();
  const a = cleanQueryPart(rawArtist.split(/,|&|\//)[0] || rawArtist).toLowerCase();
  const nt = cleanQueryPart(targetTitle).toLowerCase();
  const na = cleanQueryPart(targetArtist.split(/,|&|\//)[0] || targetArtist).toLowerCase();

  let score = 0;
  if (t === nt) score += 60;
  else if (t.includes(nt) || nt.includes(t)) score += 28;
  else score -= 35;

  if (a === na) score += 55;
  else if (rawArtist.includes(na) || na.includes(a)) score += 24;
  else score -= 35;

  // Heavy penalty for version mismatches (e.g., remix/sped-up/cover/karaoke when target is original)
  const targetLower = targetTitle.toLowerCase();
  for (const mod of VERSION_MODIFIERS) {
    const inCandidate = rawTitle.includes(mod);
    const inTarget = targetLower.includes(mod);
    if (inCandidate && !inTarget) score -= 42;
    else if (!inCandidate && inTarget) score -= 28;
  }

  if (targetAlbum && item.albumName) {
    const al = item.albumName.toLowerCase();
    const tal = targetAlbum.toLowerCase();
    if (al === tal) score += 16;
    else if (al.includes(tal) || tal.includes(al)) score += 8;
  }

  if (targetDurationSec && item.duration) {
    const diff = Math.abs(item.duration - targetDurationSec);
    if (diff <= 2) score += 26;
    else if (diff <= 5) score += 18;
    else if (diff <= 12) score += 6;
    else if (diff > 45) score -= 60;
    else if (diff > 20) score -= 32;
  }

  // Keep sync format as a tie-breaker so a wrong version never beats the real track
  if (item.lyricsfile && item.hasWordSync) score += 18;
  if (item.syncedLyrics) score += 14;
  if (item.plainLyrics) score += 4;

  return score;
}

export function buildLyricsResultFromCandidate(
  item: LrcLibItem,
  fallbackTitle: string,
  fallbackArtist: string,
  geniusUrl: string,
): LyricsResult | null {
  if (item.instrumental) {
    return {
      found: true,
      instrumental: true,
      syncMode: 'none',
      source: 'lrclib',
      title: item.trackName || fallbackTitle,
      artist: item.artistName || fallbackArtist,
      geniusUrl,
      candidateId: item.id,
      lines: [],
    };
  }
  if (item.lyricsfile) {
    const wordLines = parseLyricsFileYaml(item.lyricsfile);
    if (wordLines.length > 0) {
      const hasWords = wordLines.some((l) => l.words && l.words.length > 0);
      return {
        found: true,
        instrumental: false,
        syncMode: hasWords ? 'word' : 'line',
        source: 'lrclib',
        title: item.trackName || fallbackTitle,
        artist: item.artistName || fallbackArtist,
        geniusUrl,
        candidateId: item.id,
        lines: wordLines,
      };
    }
  }
  if (item.syncedLyrics) {
    const syncedLines = parseSyncedLrc(item.syncedLyrics);
    if (syncedLines.length > 0) {
      return {
        found: true,
        instrumental: false,
        syncMode: 'line',
        source: 'lrclib',
        title: item.trackName || fallbackTitle,
        artist: item.artistName || fallbackArtist,
        geniusUrl,
        candidateId: item.id,
        lines: syncedLines,
      };
    }
  }
  if (item.plainLyrics) {
    const plainLines = parsePlainLyrics(item.plainLyrics);
    if (plainLines.length > 0) {
      return {
        found: true,
        instrumental: false,
        syncMode: 'plain',
        source: 'lrclib',
        title: item.trackName || fallbackTitle,
        artist: item.artistName || fallbackArtist,
        geniusUrl,
        candidateId: item.id,
        lines: plainLines,
      };
    }
  }
  return null;
}

export async function fetchLyricsCandidates(params: {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
}): Promise<{ candidates: LrcLibItem[]; geniusUrl: string }> {
  const cleanTitle = cleanQueryPart(params.title);
  const primaryArtist = cleanQueryPart(params.artist.split(/,|&|\//)[0] || params.artist);
  const durationSec =
    params.durationMs && params.durationMs > 0 ? Math.round(params.durationMs / 1000) : undefined;
  const geniusUrlPromise = resolveGeniusUrl(cleanTitle, primaryArtist);

  let candidates: LrcLibItem[] = [];
  try {
    const searchUrl = new URL('https://lrclib.net/api/search');
    searchUrl.searchParams.set('q', `${primaryArtist} ${cleanTitle}`.trim());
    const resp = await fetch(searchUrl.toString(), {
      headers: { 'User-Agent': 'UniversalMusic/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (resp.ok) {
      const list = (await resp.json()) as LrcLibItem[];
      if (Array.isArray(list)) {
        candidates = [...list]
          .sort(
            (a, b) =>
              scoreCandidate(b, params.title, params.artist, durationSec, params.album) -
              scoreCandidate(a, params.title, params.artist, durationSec, params.album),
          )
          .slice(0, 8);
      }
    }
  } catch {
    // Ignore search failure
  }

  return { candidates, geniusUrl: await geniusUrlPromise };
}

export async function fetchTrackLyrics(params: {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
}): Promise<LyricsResult> {
  const cleanTitle = cleanQueryPart(params.title);
  const primaryArtist = cleanQueryPart(params.artist.split(/,|&|\//)[0] || params.artist);
  const cacheKey = `${cleanTitle.toLowerCase()}|${primaryArtist.toLowerCase()}|${Math.round((params.durationMs ?? 0) / 1000)}`;

  const cached = lyricsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const durationSec =
    params.durationMs && params.durationMs > 0 ? Math.round(params.durationMs / 1000) : undefined;

  const geniusUrlPromise = resolveGeniusUrl(cleanTitle, primaryArtist);

  let bestItem: LrcLibItem | null = null;

  // 1. Exact lookup on LRCLIB
  try {
    const getUrl = new URL('https://lrclib.net/api/get');
    getUrl.searchParams.set('track_name', cleanTitle);
    getUrl.searchParams.set('artist_name', primaryArtist);
    if (params.album) getUrl.searchParams.set('album_name', params.album);
    if (durationSec) getUrl.searchParams.set('duration', String(durationSec));

    const resp = await fetch(getUrl.toString(), {
      headers: { 'User-Agent': 'UniversalMusic/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (resp.ok) {
      bestItem = (await resp.json()) as LrcLibItem;
    }
  } catch {
    // Fall back to search
  }

  // 2. Search LRCLIB if exact lookup missed or has no word-sync / synced lyrics
  if (!bestItem || (!bestItem.lyricsfile && !bestItem.syncedLyrics)) {
    try {
      const searchUrl = new URL('https://lrclib.net/api/search');
      searchUrl.searchParams.set('q', `${primaryArtist} ${cleanTitle}`.trim());
      const resp = await fetch(searchUrl.toString(), {
        headers: { 'User-Agent': 'UniversalMusic/1.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (resp.ok) {
        const list = (await resp.json()) as LrcLibItem[];
        if (Array.isArray(list) && list.length > 0) {
        const sorted = [...list].sort(
          (a, b) =>
            scoreCandidate(b, params.title, params.artist, durationSec, params.album) -
            scoreCandidate(a, params.title, params.artist, durationSec, params.album),
        );
        const top = sorted[0];
        if (
          top &&
          (!bestItem ||
            scoreCandidate(top, params.title, params.artist, durationSec, params.album) >
              scoreCandidate(bestItem, params.title, params.artist, durationSec, params.album))
        ) {
          bestItem = top;
        }
        }
      }
    } catch {
      // Ignore search failure
    }
  }

  const geniusUrl = await geniusUrlPromise;

  if (bestItem) {
    const built = buildLyricsResultFromCandidate(
      bestItem,
      params.title,
      params.artist,
      geniusUrl,
    );
    if (built) {
      lyricsCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60_000, data: built });
      return built;
    }
  }

  // 3. Fallback to lyrics.ovh plain lyrics
  try {
    const ovhResp = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(primaryArtist)}/${encodeURIComponent(cleanTitle)}`,
      { signal: AbortSignal.timeout(4000) },
    );
    if (ovhResp.ok) {
      const ovh = (await ovhResp.json()) as { lyrics?: string };
      if (ovh.lyrics) {
        const plainLines = parsePlainLyrics(ovh.lyrics);
        if (plainLines.length > 0) {
          const result: LyricsResult = {
            found: true,
            instrumental: false,
            syncMode: 'plain',
            source: 'lyrics.ovh',
            title: params.title,
            artist: params.artist,
            geniusUrl,
            lines: plainLines,
          };
          lyricsCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60_000, data: result });
          return result;
        }
      }
    }
  } catch {
    // Ignore lyrics.ovh error
  }

  const emptyResult: LyricsResult = {
    found: false,
    instrumental: false,
    syncMode: 'none',
    source: 'none',
    title: params.title,
    artist: params.artist,
    geniusUrl,
    lines: [],
  };
  lyricsCache.set(cacheKey, { expiresAt: Date.now() + 2 * 60_000, data: emptyResult });
  return emptyResult;
}
