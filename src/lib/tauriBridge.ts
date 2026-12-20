import type {
  AccountsStatusResponse,
  GroupedTrack,
  LyricsResponse,
  MusicPlatformId,
  PlatformOutcome,
  QueueRecommendationsResponse,
  SearchResponse,
  SearchType,
  TrackItem,
} from '../types';

const DEFAULT_API_BASE = 'https://universal-music.ai.studio';

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return (
    '__TAURI_INTERNALS__' in window ||
    '__TAURI__' in window ||
    window.location.protocol === 'tauri:' ||
    host === 'tauri.localhost'
  );
}

export function getRemoteApiBase(): string {
  try {
    const custom = localStorage.getItem('um_api_base_url')?.trim();
    if (
      custom &&
      /^https?:\/\//i.test(custom) &&
      !custom.includes('ais-pre-oprrx74uzfqjaulmg3nhvp')
    ) {
      return custom.replace(/\/+$/, '');
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_API_BASE;
}

export function getApiOrigin(): string {
  if (isTauriDesktop()) {
    try {
      return new URL(getRemoteApiBase()).origin;
    } catch {
      return DEFAULT_API_BASE;
    }
  }
  return typeof window !== 'undefined' ? window.location.origin : DEFAULT_API_BASE;
}

export function setRemoteApiBase(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  try {
    if (!trimmed) {
      localStorage.removeItem('um_api_base_url');
    } else if (/^https?:\/\//i.test(trimmed)) {
      localStorage.setItem('um_api_base_url', trimmed);
    }
  } catch {
    // Ignore storage errors
  }
  backendOfflineUntil = 0;
  return getRemoteApiBase();
}

export function resetBackendOfflineCache(): void {
  backendOfflineUntil = 0;
}

export async function testRemoteApiBase(rawUrl: string): Promise<{
  ok: boolean;
  status: number;
  message: string;
}> {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(cleaned)) {
    return {
      ok: false,
      status: 0,
      message: 'Bitte eine gültige URL mit https:// eingeben.',
    };
  }
  try {
    const resp = await fetch(`${cleaned}/api/app/version`, {
      cache: 'no-store',
    });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (resp.ok && ct.includes('application/json')) {
      return { ok: true, status: resp.status, message: 'Server erfolgreich verbunden!' };
    }
    if (resp.status === 404) {
      return {
        ok: false,
        status: 404,
        message:
          'Diese Adresse liefert HTTP 404. Kopiere die echte veröffentlichte URL aus dem Publish-Dialog (nicht die ais-pre- Vorschau-URL).',
      };
    }
    return {
      ok: false,
      status: resp.status,
      message: `Server antwortet mit HTTP ${resp.status} (kein API-JSON).`,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      message:
        'Server nicht erreichbar (CORS oder Netzwerkfehler). Prüfe, ob die URL öffentlich zugänglich ist.',
    };
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function upscaleArtwork(url?: string): string | null {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\./, '/600x600bb.');
}

interface ItunesSearchEntry {
  wrapperType?: string;
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackTimeMillis?: number;
  trackViewUrl?: string;
  collectionViewUrl?: string;
  artistLinkUrl?: string;
  previewUrl?: string;
  trackExplicitness?: string;
}

function mapItunesItem(entry: ItunesSearchEntry, fallbackType: SearchType): TrackItem | null {
  const artist = entry.artistName || 'Unknown Artist';
  const kind =
    entry.wrapperType === 'collection' || fallbackType === 'album'
      ? 'album'
      : entry.wrapperType === 'artist' || fallbackType === 'artist'
        ? 'artist'
        : 'song';

  if (kind === 'song' && !entry.trackName) return null;
  if (kind === 'album' && !entry.collectionName) return null;

  const rawId = entry.trackId ?? entry.collectionId ?? entry.artistId;
  if (!rawId) return null;

  return {
    id: `apple-music:${kind}:${rawId}`,
    platform: 'apple-music',
    title: kind === 'song' ? entry.trackName! : kind === 'album' ? entry.collectionName! : artist,
    artist,
    album: entry.collectionName || entry.trackName || '',
    coverUrl: upscaleArtwork(entry.artworkUrl100),
    releaseDate: entry.releaseDate ? entry.releaseDate.slice(0, 10) : null,
    durationMs: entry.trackTimeMillis ?? null,
    externalUrl:
      entry.trackViewUrl ||
      entry.collectionViewUrl ||
      entry.artistLinkUrl ||
      'https://music.apple.com',
    previewUrl: entry.previewUrl || null,
    type: kind,
    explicit: entry.trackExplicitness === 'explicit',
  };
}

let jsonpCounter = 0;

function fetchItunesJsonp(
  term: string,
  country: string,
  entity: 'song' | 'album' | 'musicArtist',
  limit: number,
): Promise<{ results?: ItunesSearchEntry[] } | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const cbName = `__um_itunes_cb_${Date.now()}_${++jsonpCounter}`;
    const script = document.createElement('script');
    const win = window as unknown as Record<string, unknown>;
    let settled = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        delete win[cbName];
      } catch {
        win[cbName] = undefined;
      }
      script.remove();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 8000);

    win[cbName] = (payload: { results?: ItunesSearchEntry[] }) => {
      cleanup();
      resolve(payload);
    };

    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term);
    url.searchParams.set('country', country || 'DE');
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', entity);
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('callback', cbName);

    script.src = url.toString();
    script.async = true;
    script.onerror = () => {
      cleanup();
      resolve(null);
    };
    document.head.appendChild(script);
  });
}

async function fetchItunesCatalog(
  nativeFetch: typeof fetch,
  term: string,
  country: string,
  entity: 'song' | 'album' | 'musicArtist',
  limit = 20,
): Promise<TrackItem[]> {
  const sType: SearchType =
    entity === 'album' ? 'album' : entity === 'musicArtist' ? 'artist' : 'song';
  const parseResults = (data: { results?: ItunesSearchEntry[] } | null): TrackItem[] =>
    (data?.results ?? [])
      .map((entry) => mapItunesItem(entry, sType))
      .filter((item): item is TrackItem => Boolean(item));

  // Layer 1: Native Rust command inside Tauri Windows app (immune to CORS/CSP/WebView2 blocks)
  const tauriInternals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (tauriInternals && typeof tauriInternals.invoke === 'function') {
    try {
      const rawJson = await tauriInternals.invoke('fetch_itunes_json', {
        term,
        country: country || 'DE',
        entity,
        limit,
      });
      if (typeof rawJson === 'string' && rawJson.trim()) {
        const parsed = JSON.parse(rawJson) as { results?: ItunesSearchEntry[] };
        const mapped = parseResults(parsed);
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // Fall through to browser fetch
    }
  }

  // Layer 2: Direct CORS fetch with credentials omitted
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term);
    url.searchParams.set('country', country || 'DE');
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', entity);
    url.searchParams.set('limit', String(limit));

    const resp = await nativeFetch(url.toString(), {
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const text = await resp.text();
      const data = JSON.parse(text) as { results?: ItunesSearchEntry[] };
      const mapped = parseResults(data);
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // Fall through to JSONP
  }

  // Layer 3: JSONP script fallback
  const jsonpData = await fetchItunesJsonp(term, country || 'DE', entity, limit);
  return parseResults(jsonpData);
}

function buildFallbackSearchResponse(
  query: string,
  type: SearchType,
  items: TrackItem[],
  requestedPlatforms: MusicPlatformId[],
): SearchResponse {
  const grouped: GroupedTrack[] = items.map((item) => ({
    groupKey: `${item.title.toLowerCase()}::${item.artist.toLowerCase()}`,
    title: item.title,
    artist: item.artist,
    album: item.album,
    coverUrl: item.coverUrl,
    releaseDate: item.releaseDate,
    durationMs: item.durationMs,
    primaryPlatform: item.platform,
    playablePreviewUrl: item.previewUrl,
    playablePlatform: item.previewUrl ? item.platform : null,
    platforms: [item],
  }));

  const fallbackUrls: Record<MusicPlatformId, string> = {
    'apple-music': `https://music.apple.com/search?term=${encodeURIComponent(query)}`,
    spotify: `https://open.spotify.com/search/${encodeURIComponent(query)}`,
    soundcloud: `https://soundcloud.com/search?q=${encodeURIComponent(query)}`,
    'youtube-music': `https://music.youtube.com/search?q=${encodeURIComponent(query)}`,
    deezer: `https://www.deezer.com/search/${encodeURIComponent(query)}`,
    tidal: `https://listen.tidal.com/search?q=${encodeURIComponent(query)}`,
  };

  const outcomes: PlatformOutcome[] = requestedPlatforms.map((platform) => {
    if (platform === 'apple-music') {
      return {
        platform,
        status: 'ok',
        count: items.length,
        fallbackSearchUrl: fallbackUrls[platform],
      };
    }
    return {
      platform,
      status: 'unconfigured',
      message: 'Backend-Server nicht erreichbar (lokaler Katalog-Modus aktiv).',
      count: 0,
      fallbackSearchUrl: fallbackUrls[platform],
    };
  });

  return { query, type, outcomes, items, grouped };
}

function parseLrcLines(lrc: string): LyricsResponse['lines'] {
  const lines: LyricsResponse['lines'] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    const match = rawLine.match(/^\[(\d{2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const msRaw = match[3] || '0';
    const ms = Number(msRaw.padEnd(3, '0').slice(0, 3));
    const text = match[4].trim();
    if (!text) continue;
    lines.push({
      text,
      startMs: min * 60000 + sec * 1000 + ms,
      endMs: null,
    });
  }
  return lines;
}

async function handleLocalApiFallback(
  nativeFetch: typeof fetch,
  url: URL,
  init?: RequestInit,
): Promise<Response> {
  const pathname = url.pathname;

  if (pathname === '/api/accounts/status') {
    const payload: AccountsStatusResponse = {
      redirectUri: null,
      adminUnlocked: false,
      platforms: {
        'apple-music': {
          status: 'connected',
          mode: 'catalog',
          displayName: 'Apple Music Katalog',
          configured: true,
          detail: 'Direkt im Desktop-Modus aktiv (30-Sek.-Hörproben).',
        },
        spotify: {
          status: 'disconnected',
          displayName: null,
          configured: false,
          detail:
            'Das Online-Backend ist nicht erreichbar (erst nach Publish verfügbar). Spotify-Login braucht den laufenden Server.',
        },
        soundcloud: {
          status: 'disconnected',
          displayName: null,
          configured: false,
          detail:
            'Das Online-Backend ist nicht erreichbar (erst nach Publish verfügbar). SoundCloud-Login braucht den laufenden Server.',
        },
        'youtube-music': {
          status: 'disconnected',
          displayName: null,
          configured: false,
          detail:
            'Das Online-Backend ist nicht erreichbar (erst nach Publish verfügbar). YouTube-Login braucht den laufenden Server.',
        },
        deezer: {
          status: 'disconnected',
          displayName: null,
          configured: false,
          detail: 'In Arbeit.',
        },
      },
    };
    return jsonResponse(payload);
  }

  if (pathname === '/api/discover') {
    const country = url.searchParams.get('country') || 'DE';
    const [popular, newReleases] = await Promise.all([
      fetchItunesCatalog(nativeFetch, 'top hits', country, 'song', 16),
      fetchItunesCatalog(nativeFetch, 'new music 2026', country, 'song', 16),
    ]);
    return jsonResponse({ popular, newReleases });
  }

  if (pathname === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    const sType = (url.searchParams.get('type') || 'song') as SearchType;
    const country = url.searchParams.get('country') || 'DE';
    const rawPlatforms = url.searchParams.get('platforms') || 'apple-music';
    const platforms = rawPlatforms
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean) as MusicPlatformId[];

    if (!q) {
      return jsonResponse(buildFallbackSearchResponse('', sType, [], platforms));
    }

    const entity =
      sType === 'album' ? 'album' : sType === 'artist' ? 'musicArtist' : 'song';
    const items = await fetchItunesCatalog(nativeFetch, q, country, entity, 24);
    return jsonResponse(buildFallbackSearchResponse(q, sType, items, platforms));
  }

  if (pathname === '/api/resolve-preview') {
    const title = url.searchParams.get('title') || '';
    const artist = url.searchParams.get('artist') || '';
    const items = await fetchItunesCatalog(
      nativeFetch,
      `${title} ${artist}`.trim(),
      'DE',
      'song',
      3,
    );
    return jsonResponse({ previewUrl: items.find((i) => i.previewUrl)?.previewUrl ?? null });
  }

  if (pathname === '/api/queue/recommendations' && init?.method?.toUpperCase() === 'POST') {
    let seeds: Array<{ title: string; artist: string; weight?: number }> = [];
    let excludeKeys: string[] = [];
    let negativeArtists: string[] = [];
    let country = 'DE';
    let count = 8;
    try {
      const body = JSON.parse(String(init.body || '{}')) as {
        seeds?: Array<{ title: string; artist: string; weight?: number }>;
        excludeKeys?: string[];
        negativeArtists?: string[];
        country?: string;
        count?: number;
      };
      if (Array.isArray(body.seeds)) seeds = body.seeds;
      if (Array.isArray(body.excludeKeys)) excludeKeys = body.excludeKeys;
      if (Array.isArray(body.negativeArtists)) negativeArtists = body.negativeArtists;
      if (body.country) country = body.country;
      if (typeof body.count === 'number') count = body.count;
    } catch {
      // Ignore parse errors
    }

    const excluded = new Set(excludeKeys.map((k) => k.toLowerCase()));
    const negNorms = new Set(
      negativeArtists
        .map((a) => (a.split(/\s*(?:,|&|feat\.|ft\.)\s*/i)[0] || a).toLowerCase().trim())
        .filter(Boolean),
    );
    const artistWeightMap = new Map<string, number>();
    for (const s of seeds) {
      const primary = (s.artist.split(/\s*(?:,|&|feat\.|ft\.)\s*/i)[0] || s.artist).trim();
      const norm = primary.toLowerCase();
      if (!primary || negNorms.has(norm)) continue;
      const w = typeof s.weight === 'number' && s.weight > 0 ? s.weight : 1;
      artistWeightMap.set(primary, (artistWeightMap.get(primary) ?? 0) + w);
    }
    const topArtists = Array.from(artistWeightMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .slice(0, 5);
    const queryTerm =
      topArtists.length > 0
        ? topArtists[Math.floor(Math.random() * Math.min(3, topArtists.length))]
        : 'top pop hits';
    const candidates = await fetchItunesCatalog(nativeFetch, queryTerm, country, 'song', 28);
    const tracks = candidates
      .filter((tr) => {
        const key = `${tr.title.toLowerCase()}::${(tr.artist.split(/\s*(?:,|&|feat\.|ft\.)\s*/i)[0] || tr.artist).toLowerCase().trim()}`;
        const artistNorm = (tr.artist.split(/\s*(?:,|&|feat\.|ft\.)\s*/i)[0] || tr.artist)
          .toLowerCase()
          .trim();
        return (
          !excluded.has(tr.id.toLowerCase()) &&
          !excluded.has(key) &&
          !negNorms.has(artistNorm)
        );
      })
      .sort(() => Math.random() - 0.5)
      .slice(0, Math.max(1, Math.min(16, count)));

    const payload: QueueRecommendationsResponse = {
      tracks,
      topArtists,
      relatedArtists: [],
      mode: topArtists.length > 0 ? 'personalized' : 'discovery',
    };
    return jsonResponse(payload);
  }

  if (pathname === '/api/lyrics') {
    const title = (url.searchParams.get('title') || '').trim();
    const artist = (url.searchParams.get('artist') || '').trim();
    const geniusUrl = `https://genius.com/search?q=${encodeURIComponent(`${artist} ${title}`)}`;
    try {
      const lrcUrl = new URL('https://lrclib.net/api/get');
      lrcUrl.searchParams.set('track_name', title);
      lrcUrl.searchParams.set('artist_name', artist);
      const resp = await nativeFetch(lrcUrl.toString());
      if (resp.ok) {
        const data = (await resp.json()) as {
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
          instrumental?: boolean;
        };
        if (data.syncedLyrics) {
          return jsonResponse({
            found: true,
            instrumental: false,
            syncMode: 'line',
            source: 'lrclib',
            title,
            artist,
            geniusUrl,
            lines: parseLrcLines(data.syncedLyrics),
          } satisfies LyricsResponse);
        }
        if (data.plainLyrics) {
          return jsonResponse({
            found: true,
            instrumental: false,
            syncMode: 'plain',
            source: 'lrclib',
            title,
            artist,
            geniusUrl,
            lines: data.plainLyrics
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((text) => ({ text, startMs: null, endMs: null })),
          } satisfies LyricsResponse);
        }
      }
    } catch {
      // Fall through cleanly
    }
    return jsonResponse({
      found: false,
      instrumental: false,
      syncMode: 'none',
      source: 'none',
      title,
      artist,
      geniusUrl,
      lines: [],
    } satisfies LyricsResponse);
  }

  if (pathname === '/api/app/version') {
    const appVer =
      typeof (globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ === 'string'
        ? (globalThis as { __APP_VERSION__?: string }).__APP_VERSION__!
        : '1.0.7';
    const appBuildId =
      typeof (globalThis as { __APP_BUILD_ID__?: string }).__APP_BUILD_ID__ === 'string'
        ? (globalThis as { __APP_BUILD_ID__?: string }).__APP_BUILD_ID__!
        : null;
    return jsonResponse({
      version: appVer,
      buildId: appBuildId,
      downloadUrl:
        'https://github.com/helluvaboss2663-web/Universal-Music/releases/latest/download/Universal-Music-Setup.exe',
      desktopReleaseKey: null,
      desktopAsset: null,
      githubRepo: 'helluvaboss2663-web/Universal-Music',
      releaseNotes: null,
      checkedAt: new Date().toISOString(),
    });
  }

  return jsonResponse({ error: 'Offline / Backend nicht erreichbar' }, 503);
}

export async function getDesktopAutoUpdateEnabled(): Promise<boolean | null> {
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (!internals?.invoke) return null;
  try {
    return await internals.invoke<boolean>('get_auto_update_enabled');
  } catch {
    return null;
  }
}

export async function setDesktopAutoUpdateEnabled(enabled: boolean): Promise<void> {
  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    }
  ).__TAURI_INTERNALS__;
  if (!internals?.invoke) return;
  try {
    await internals.invoke('set_auto_update_enabled', { enabled });
  } catch {
    // Older desktop build without command
  }
}

export async function downloadAndRunDesktopUpdate(
  downloadUrl: string,
  options?: { releaseKey?: string | null; silent?: boolean },
): Promise<{ mode: 'installer' | 'browser'; message: string }> {
  const cleaned = downloadUrl.trim();
  if (!/^https:\/\//i.test(cleaned)) {
    throw new Error('Nur sichere https:// Download-Links sind erlaubt.');
  }

  const internals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    }
  ).__TAURI_INTERNALS__;

  if (internals?.invoke) {
    try {
      await internals.invoke<string>('download_and_run_update', {
        url: cleaned,
        releaseKey: options?.releaseKey ?? null,
        silent: options?.silent ?? false,
      });
      return {
        mode: 'installer',
        message: 'Setup wird gestartet – die App schließt sich zur Installation.',
      };
    } catch {
      // Older desktop builds (<= v1.0.5) don't have download_and_run_update yet; fall back to system browser
      try {
        await internals.invoke('open_external_url', { url: cleaned });
        return {
          mode: 'browser',
          message: 'Download wurde im Standard-Browser gestartet. Danach die Setup.exe ausführen.',
        };
      } catch {
        // Fall through to window.location below
      }
    }
  }

  // Last-resort browser download fallback
  const anchor = document.createElement('a');
  anchor.href = cleaned;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  return {
    mode: 'browser',
    message: 'Download wurde geöffnet. Danach die neue Setup.exe ausführen.',
  };
}

let bridgeInstalled = false;
let backendOfflineUntil = 0;

export function installTauriApiBridge(): void {
  if (bridgeInstalled || !isTauriDesktop()) return;
  bridgeInstalled = true;

  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    let parsed: URL | null = null;
    try {
      parsed = new URL(rawUrl, window.location.origin);
    } catch {
      return nativeFetch(input, init);
    }

    const isLocalOrigin = parsed.origin === window.location.origin;
    const isApiRequest =
      isLocalOrigin &&
      (parsed.pathname.startsWith('/api/') || parsed.pathname.startsWith('/auth/'));

    if (!isApiRequest) {
      return nativeFetch(input, init);
    }

    const isVersionCheck = parsed.pathname === '/api/app/version';
    const isGoogleSignIn = parsed.pathname.startsWith('/api/auth/google-signin/');

    // Always allow /api/app/version and desktop Google sign-in calls to reach the live server
    if (!isVersionCheck && !isGoogleSignIn && Date.now() < backendOfflineUntil) {
      return handleLocalApiFallback(nativeFetch, parsed, init);
    }

    const remoteUrl = `${getRemoteApiBase()}${parsed.pathname}${parsed.search}`;
    try {
      const resp = await nativeFetch(remoteUrl, {
        ...init,
        credentials: init?.credentials ?? 'include',
      });
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (isGoogleSignIn && contentType.includes('application/json')) {
        if (resp.ok) backendOfflineUntil = 0;
        return resp;
      }
      if (resp.ok && contentType.includes('application/json')) {
        backendOfflineUntil = 0;
        return resp;
      }
      if (!isVersionCheck && !isGoogleSignIn) {
        backendOfflineUntil = Date.now() + 120_000;
      }
    } catch (err) {
      if (init?.signal?.aborted) {
        throw err;
      }
      if (!isVersionCheck && !isGoogleSignIn) {
        backendOfflineUntil = Date.now() + 120_000;
      }
    }

    return handleLocalApiFallback(nativeFetch, parsed, init);
  };
}
