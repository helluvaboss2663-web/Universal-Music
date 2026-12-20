import { type ProviderTokenRecord } from './oauthHelpers.ts';

export type MusicPlatformId =
  | 'apple-music'
  | 'spotify'
  | 'soundcloud'
  | 'youtube-music'
  | 'deezer'
  | 'tidal';
export type SearchType = 'all' | 'song' | 'artist' | 'album';

export interface TrackItem {
  id: string;
  platform: MusicPlatformId;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  releaseDate: string | null;
  durationMs: number | null;
  externalUrl: string;
  previewUrl: string | null;
  type: 'song' | 'album' | 'artist';
  explicit?: boolean;
}

export interface GroupedTrack {
  groupKey: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string | null;
  releaseDate: string | null;
  durationMs: number | null;
  primaryPlatform: MusicPlatformId;
  playablePreviewUrl: string | null;
  playablePlatform: MusicPlatformId | null;
  platforms: TrackItem[];
}

export interface PlatformSearchOutcome {
  platform: MusicPlatformId;
  status: 'ok' | 'unconfigured' | 'auth_required' | 'error';
  message?: string;
  items: TrackItem[];
  fallbackSearchUrl: string;
}

function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function buildPlatformFallbackSearchUrl(
  platform: MusicPlatformId,
  query: string,
): string {
  const encoded = encodeURIComponent(query.trim());
  switch (platform) {
    case 'spotify':
      return `https://open.spotify.com/search/${encoded}`;
    case 'soundcloud':
      return `https://soundcloud.com/search/sounds?q=${encoded}`;
    case 'apple-music':
      return `https://music.apple.com/search?term=${encoded}`;
    case 'youtube-music':
      return `https://music.youtube.com/search?q=${encoded}`;
    case 'deezer':
      return `https://www.deezer.com/search/${encoded}`;
    case 'tidal':
      return `https://listen.tidal.com/search?q=${encoded}`;
  }
}

function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\((feat\.|ft\.|with|remaster|official|audio|video|lyrics)[^)]*\)/gi, '')
    .replace(/\[(feat\.|ft\.|with|remaster|official|audio|video|lyrics)[^\]]*\]/gi, '')
    .replace(/\s*-\s*(remaster(ed)?|radio edit|single version|album version|explicit|clean).*$/gi, '')
    .replace(/[^a-z0-9äöüß]+/gi, ' ')
    .trim();
}

export function groupTracksAcrossPlatforms(items: TrackItem[]): GroupedTrack[] {
  const map = new Map<string, GroupedTrack>();

  for (const item of items) {
    const titleKey = normalizeMatchText(item.title);
    const artistKey = normalizeMatchText(item.artist.split(/,|&|feat\./i)[0] || item.artist);
    const key =
      item.type === 'artist'
        ? `artist::${artistKey || titleKey}`
        : `${item.type}::${titleKey}::${artistKey}`;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        groupKey: key,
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
      });
    } else {
      const alreadyHasPlatform = existing.platforms.some((p) => p.platform === item.platform);
      if (!alreadyHasPlatform) {
        existing.platforms.push(item);
      }
      if (!existing.coverUrl && item.coverUrl) {
        existing.coverUrl = item.coverUrl;
      }
      if (!existing.durationMs && item.durationMs) {
        existing.durationMs = item.durationMs;
      }
      if (!existing.releaseDate && item.releaseDate) {
        existing.releaseDate = item.releaseDate;
      }
      if (!existing.playablePreviewUrl && item.previewUrl) {
        existing.playablePreviewUrl = item.previewUrl;
        existing.playablePlatform = item.platform;
      }
    }
  }

  return Array.from(map.values());
}

function parseIsoDurationToMs(iso: string | undefined): number | null {
  if (!iso) return null;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  return ((hours * 3600 + minutes * 60 + seconds) * 1000) || null;
}

export async function searchAppleMusic(
  query: string,
  searchType: SearchType,
  limit = 16,
  country = 'DE',
): Promise<PlatformSearchOutcome> {
  const fallbackSearchUrl = buildPlatformFallbackSearchUrl('apple-music', query);
  const entityMap: Record<SearchType, string> = {
    all: 'song',
    song: 'song',
    album: 'album',
    artist: 'musicArtist',
  };

  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', query);
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', entityMap[searchType]);
    url.searchParams.set('limit', String(Math.min(limit, 30)));
    url.searchParams.set('country', country);

    const resp = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      return {
        platform: 'apple-music',
        status: 'error',
        message: `Apple Music API HTTP ${resp.status}`,
        items: [],
        fallbackSearchUrl,
      };
    }

    const data = (await resp.json()) as {
      results?: Array<{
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
        wrapperType?: string;
      }>;
    };

    const items: TrackItem[] = (data.results ?? [])
      .map((row): TrackItem | null => {
        const isAlbum = searchType === 'album' || row.wrapperType === 'collection';
        const isArtist = searchType === 'artist' || row.wrapperType === 'artist';

        const title = isArtist
          ? row.artistName || ''
          : isAlbum
            ? row.collectionName || ''
            : row.trackName || row.collectionName || '';
        if (!title) return null;

        const externalUrl =
          sanitizeHttpUrl(row.trackViewUrl) ||
          sanitizeHttpUrl(row.collectionViewUrl) ||
          sanitizeHttpUrl(row.artistLinkUrl) ||
          fallbackSearchUrl;

        const rawArtwork = row.artworkUrl100
          ? row.artworkUrl100.replace('100x100bb', '600x600bb')
          : null;

        return {
          id: `apple-${row.trackId ?? row.collectionId ?? row.artistId ?? Math.random().toString(36).slice(2)}`,
          platform: 'apple-music',
          title,
          artist: row.artistName || 'Unbekannter Künstler',
          album: isArtist ? 'Künstlerprofil' : row.collectionName || 'Single',
          coverUrl: sanitizeHttpUrl(rawArtwork),
          releaseDate: row.releaseDate ? row.releaseDate.slice(0, 10) : null,
          durationMs: typeof row.trackTimeMillis === 'number' ? row.trackTimeMillis : null,
          externalUrl,
          previewUrl: sanitizeHttpUrl(row.previewUrl),
          type: isArtist ? 'artist' : isAlbum ? 'album' : 'song',
          explicit: row.trackExplicitness === 'explicit',
        };
      })
      .filter((x): x is TrackItem => x !== null);

    return {
      platform: 'apple-music',
      status: 'ok',
      items,
      fallbackSearchUrl,
    };
  } catch (err) {
    return {
      platform: 'apple-music',
      status: 'error',
      message: err instanceof Error ? err.message : 'Verbindung zu Apple Music fehlgeschlagen',
      items: [],
      fallbackSearchUrl,
    };
  }
}

let cachedSpotifyAppToken: { token: string; expiresAt: number } | null = null;

async function getSpotifyAppAccessToken(
  clientId: string,
  clientSecret: string,
): Promise<string | null> {
  const now = Date.now();
  if (cachedSpotifyAppToken && cachedSpotifyAppToken.expiresAt > now + 60_000) {
    return cachedSpotifyAppToken.token;
  }
  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    cachedSpotifyAppToken = {
      token: data.access_token,
      expiresAt: now + (data.expires_in ?? 3600) * 1000,
    };
    return data.access_token;
  } catch {
    return null;
  }
}

export async function searchSpotify(
  query: string,
  searchType: SearchType,
  userToken: ProviderTokenRecord | null,
  limit = 16,
): Promise<PlatformSearchOutcome> {
  const fallbackSearchUrl = buildPlatformFallbackSearchUrl('spotify', query);
  const clientId = process.env['SPOTIFY_CLIENT_ID'] || '';
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'] || '';

  let bearerToken: string | null = userToken?.accessToken ?? null;
  let usingAppToken = false;

  if (!bearerToken) {
    if (!clientId || !clientSecret) {
      return {
        platform: 'spotify',
        status: 'unconfigured',
        message: 'Spotify-Suche ist aktuell nicht eingerichtet.',
        items: [],
        fallbackSearchUrl,
      };
    }
    bearerToken = await getSpotifyAppAccessToken(clientId, clientSecret);
    usingAppToken = true;
    if (!bearerToken) {
      return {
        platform: 'spotify',
        status: 'auth_required',
        message: 'Bitte Spotify-Konto unter Connected Platforms verbinden.',
        items: [],
        fallbackSearchUrl,
      };
    }
  }

  const spType =
    searchType === 'album' ? 'album' : searchType === 'artist' ? 'artist' : 'track';

  const runSearchRequest = async (token: string): Promise<Response> => {
    const url = new URL('https://api.spotify.com/v1/search');
    url.searchParams.set('q', query);
    url.searchParams.set('type', spType);
    // Spotify Web API Development Mode restricts /v1/search limit to 1–10.
    url.searchParams.set('limit', String(Math.min(Math.max(1, limit), 10)));
    return fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
  };

  try {
    let resp: Response | null = null;
    try {
      resp = await runSearchRequest(bearerToken);
    } catch {
      resp = null;
    }

    // If a connected user token fails (e.g., 403 for non-Premium / non-allowlisted users in Dev Mode,
    // or 401 expired, or transient failure), transparently fall back to app client_credentials token
    if (
      !usingAppToken &&
      (!resp || resp.status === 401 || resp.status === 403 || !resp.ok) &&
      clientId &&
      clientSecret
    ) {
      const appToken = await getSpotifyAppAccessToken(clientId, clientSecret);
      if (appToken) {
        try {
          const fallbackResp = await runSearchRequest(appToken);
          if (fallbackResp.ok || !resp) {
            resp = fallbackResp;
            usingAppToken = true;
          }
        } catch {
          // Keep original response error below
        }
      }
    }

    if (!resp) {
      return {
        platform: 'spotify',
        status: 'error',
        message: 'Verbindung zu Spotify fehlgeschlagen.',
        items: [],
        fallbackSearchUrl,
      };
    }

    if (resp.status === 401) {
      if (usingAppToken) {
        cachedSpotifyAppToken = null;
      }
      return {
        platform: 'spotify',
        status: 'auth_required',
        message: 'Spotify-Sitzung abgelaufen. Bitte erneut anmelden.',
        items: [],
        fallbackSearchUrl,
      };
    }

    if (resp.status === 403) {
      return {
        platform: 'spotify',
        status: 'error',
        message:
          'Spotify blockiert die Suche für dieses Konto (im Spotify Development Mode sind Premium und Nutzer-Freigabe im Developer Dashboard erforderlich).',
        items: [],
        fallbackSearchUrl,
      };
    }

    if (!resp.ok) {
      return {
        platform: 'spotify',
        status: 'error',
        message: `Spotify API HTTP ${resp.status}`,
        items: [],
        fallbackSearchUrl,
      };
    }

    const data = (await resp.json()) as {
      tracks?: {
        items?: Array<{
          id: string;
          name: string;
          artists?: Array<{ name: string }>;
          album?: { name: string; release_date?: string; images?: Array<{ url: string }> };
          duration_ms?: number;
          preview_url?: string | null;
          explicit?: boolean;
          external_urls?: { spotify?: string };
        }>;
      };
      albums?: {
        items?: Array<{
          id: string;
          name: string;
          artists?: Array<{ name: string }>;
          release_date?: string;
          images?: Array<{ url: string }>;
          external_urls?: { spotify?: string };
        }>;
      };
      artists?: {
        items?: Array<{
          id: string;
          name: string;
          images?: Array<{ url: string }>;
          external_urls?: { spotify?: string };
        }>;
      };
    };

    const items: TrackItem[] = [];

    if (spType === 'track') {
      for (const t of data.tracks?.items ?? []) {
        items.push({
          id: `spotify-track-${t.id}`,
          platform: 'spotify',
          title: t.name,
          artist: (t.artists ?? []).map((a) => a.name).join(', ') || 'Unbekannter Künstler',
          album: t.album?.name || 'Single',
          coverUrl: sanitizeHttpUrl(t.album?.images?.[0]?.url),
          releaseDate: t.album?.release_date || null,
          durationMs: t.duration_ms ?? null,
          externalUrl: sanitizeHttpUrl(t.external_urls?.spotify) || fallbackSearchUrl,
          previewUrl: sanitizeHttpUrl(t.preview_url),
          type: 'song',
          explicit: Boolean(t.explicit),
        });
      }
    } else if (spType === 'album') {
      for (const a of data.albums?.items ?? []) {
        items.push({
          id: `spotify-album-${a.id}`,
          platform: 'spotify',
          title: a.name,
          artist: (a.artists ?? []).map((x) => x.name).join(', ') || 'Unbekannter Künstler',
          album: a.name,
          coverUrl: sanitizeHttpUrl(a.images?.[0]?.url),
          releaseDate: a.release_date || null,
          durationMs: null,
          externalUrl: sanitizeHttpUrl(a.external_urls?.spotify) || fallbackSearchUrl,
          previewUrl: null,
          type: 'album',
        });
      }
    } else {
      for (const ar of data.artists?.items ?? []) {
        items.push({
          id: `spotify-artist-${ar.id}`,
          platform: 'spotify',
          title: ar.name,
          artist: ar.name,
          album: 'Künstlerprofil',
          coverUrl: sanitizeHttpUrl(ar.images?.[0]?.url),
          releaseDate: null,
          durationMs: null,
          externalUrl: sanitizeHttpUrl(ar.external_urls?.spotify) || fallbackSearchUrl,
          previewUrl: null,
          type: 'artist',
        });
      }
    }

    return {
      platform: 'spotify',
      status: 'ok',
      items,
      fallbackSearchUrl,
    };
  } catch (err) {
    return {
      platform: 'spotify',
      status: 'error',
      message: err instanceof Error ? err.message : 'Verbindung zu Spotify fehlgeschlagen',
      items: [],
      fallbackSearchUrl,
    };
  }
}

export async function searchSoundCloud(
  query: string,
  userToken: ProviderTokenRecord | null,
  limit = 16,
): Promise<PlatformSearchOutcome> {
  const fallbackSearchUrl = buildPlatformFallbackSearchUrl('soundcloud', query);
  const clientId = process.env['SOUNDCLOUD_CLIENT_ID'] || '';
  const clientSecret = process.env['SOUNDCLOUD_CLIENT_SECRET'] || '';

  if (!userToken?.accessToken) {
    if (!clientId || !clientSecret) {
      return {
        platform: 'soundcloud',
        status: 'unconfigured',
        message: 'SoundCloud-Suche ist aktuell nicht eingerichtet.',
        items: [],
        fallbackSearchUrl,
      };
    }
    return {
      platform: 'soundcloud',
      status: 'auth_required',
      message: 'Bitte SoundCloud-Konto unter Konten verbinden.',
      items: [],
      fallbackSearchUrl,
    };
  }

  try {
    const url = new URL('https://api.soundcloud.com/tracks');
    url.searchParams.set('q', query);
    url.searchParams.set('limit', String(Math.min(limit, 25)));
    url.searchParams.set('access', 'playable');

    const resp = await fetch(url.toString(), {
      headers: {
        Authorization: `OAuth ${userToken.accessToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (resp.status === 401) {
      return {
        platform: 'soundcloud',
        status: 'auth_required',
        message: 'SoundCloud-Sitzung abgelaufen. Bitte erneut anmelden.',
        items: [],
        fallbackSearchUrl,
      };
    }

    if (!resp.ok) {
      return {
        platform: 'soundcloud',
        status: 'error',
        message: `SoundCloud API HTTP ${resp.status}`,
        items: [],
        fallbackSearchUrl,
      };
    }

    const tracks = (await resp.json()) as Array<{
      id: number;
      title?: string;
      duration?: number;
      created_at?: string;
      artwork_url?: string | null;
      permalink_url?: string;
      genre?: string;
      user?: { username?: string; avatar_url?: string };
    }>;

    const items: TrackItem[] = (Array.isArray(tracks) ? tracks : []).map((t) => {
      const art = (t.artwork_url || t.user?.avatar_url || '').replace('-large.', '-t500x500.');
      return {
        id: `sc-${t.id}`,
        platform: 'soundcloud',
        title: t.title || 'Unbekannter Track',
        artist: t.user?.username || 'Unbekannter Künstler',
        album: t.genre || 'SoundCloud Upload',
        coverUrl: sanitizeHttpUrl(art),
        releaseDate: t.created_at ? t.created_at.slice(0, 10) : null,
        durationMs: typeof t.duration === 'number' ? t.duration : null,
        externalUrl: sanitizeHttpUrl(t.permalink_url) || fallbackSearchUrl,
        previewUrl: null,
        type: 'song',
      };
    });

    return {
      platform: 'soundcloud',
      status: 'ok',
      items,
      fallbackSearchUrl,
    };
  } catch (err) {
    return {
      platform: 'soundcloud',
      status: 'error',
      message: err instanceof Error ? err.message : 'Verbindung zu SoundCloud fehlgeschlagen',
      items: [],
      fallbackSearchUrl,
    };
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m;
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseDurationLabelToMs(label: string | undefined): number | null {
  if (!label) return null;
  const parts = label.trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return (parts[0] * 60 + parts[1]) * 1000;
  }
  if (parts.length === 3) {
    return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  }
  return null;
}

async function searchYouTubePublic(
  query: string,
  limit = 12,
  country = 'DE',
): Promise<TrackItem[]> {
  const url = new URL('https://www.youtube.com/results');
  url.searchParams.set('search_query', query);
  url.searchParams.set('gl', country);

  const resp = await fetch(url.toString(), {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': country === 'DE' ? 'de-DE,de;q=0.9,en;q=0.8' : 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) return [];

  const html = await resp.text();
  const match = html.match(/var ytInitialData = (\{.+?\});<\/script>/);
  if (!match?.[1]) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1]);
  } catch {
    return [];
  }

  const root = parsed as {
    contents?: {
      twoColumnSearchResultsRenderer?: {
        primaryContents?: {
          sectionListRenderer?: {
            contents?: Array<{
              itemSectionRenderer?: {
                contents?: Array<{
                  videoRenderer?: {
                    videoId?: string;
                    title?: { runs?: Array<{ text?: string }>; simpleText?: string };
                    ownerText?: { runs?: Array<{ text?: string }> };
                    longBylineText?: { runs?: Array<{ text?: string }> };
                    lengthText?: { simpleText?: string };
                    thumbnail?: { thumbnails?: Array<{ url?: string }> };
                  };
                }>;
              };
            }>;
          };
        };
      };
    };
  };

  const sections =
    root.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
      ?.contents ?? [];
  const items: TrackItem[] = [];
  const seen = new Set<string>();

  for (const sec of sections) {
    for (const row of sec.itemSectionRenderer?.contents ?? []) {
      const v = row.videoRenderer;
      if (!v?.videoId || seen.has(v.videoId)) continue;
      // Skip live streams without lengthText
      const durationMs = parseDurationLabelToMs(v.lengthText?.simpleText);
      if (!v.lengthText?.simpleText && !durationMs) continue;

      seen.add(v.videoId);
      const rawTitle =
        v.title?.runs?.map((r) => r.text || '').join('') ||
        v.title?.simpleText ||
        'YouTube Music';
      const rawChannel =
        v.ownerText?.runs?.[0]?.text ||
        v.longBylineText?.runs?.[0]?.text ||
        'YouTube Music';
      const thumbs = v.thumbnail?.thumbnails ?? [];
      const bestThumb =
        thumbs[thumbs.length - 1]?.url ||
        `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg`;

      items.push({
        id: `ytm-${v.videoId}`,
        platform: 'youtube-music',
        title: decodeHtmlEntities(rawTitle.trim()),
        artist: decodeHtmlEntities(rawChannel.replace(/\s*-\s*Topic$/i, '').trim()),
        album: 'YouTube Music',
        coverUrl: sanitizeHttpUrl(bestThumb),
        releaseDate: null,
        durationMs,
        externalUrl: `https://music.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`,
        previewUrl: null,
        type: 'song',
      });

      if (items.length >= limit) break;
    }
    if (items.length >= limit) break;
  }

  return items;
}

export async function searchYouTubeMusic(
  query: string,
  userToken: ProviderTokenRecord | null,
  limit = 12,
  country = 'DE',
): Promise<PlatformSearchOutcome> {
  const fallbackSearchUrl = buildPlatformFallbackSearchUrl('youtube-music', query);
  const apiKey = process.env['YOUTUBE_API_KEY'] || '';

  if (!apiKey && !userToken?.accessToken) {
    const hasOauthCreds = Boolean(
      process.env['YOUTUBE_CLIENT_ID'] && process.env['YOUTUBE_CLIENT_SECRET'],
    );
    return {
      platform: 'youtube-music',
      status: hasOauthCreds ? 'auth_required' : 'unconfigured',
      message: hasOauthCreds
        ? 'Bitte Google / YouTube-Konto unter Connected Platforms verbinden.'
        : 'YouTube Music-Suche ist aktuell nicht eingerichtet.',
      items: [],
      fallbackSearchUrl,
    };
  }

  const runDataApiSearch = async (
    useCategoryFilter: boolean,
    authMode: 'oauth' | 'key',
  ): Promise<{
    ok: boolean;
    status: number;
    errorMessage?: string;
    rawItems: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        channelTitle?: string;
        publishedAt?: string;
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
    }>;
  }> => {
    const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('type', 'video');
    searchUrl.searchParams.set('regionCode', country);
    if (useCategoryFilter) {
      searchUrl.searchParams.set('videoCategoryId', '10');
    }
    searchUrl.searchParams.set('maxResults', String(Math.min(limit, 20)));

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authMode === 'oauth' && userToken?.accessToken) {
      headers['Authorization'] = `Bearer ${userToken.accessToken}`;
    } else if (apiKey) {
      searchUrl.searchParams.set('key', apiKey);
    }

    const resp = await fetch(searchUrl.toString(), {
      headers,
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      let googleMsg: string | undefined;
      try {
        const errJson = (await resp.json()) as { error?: { message?: string } };
        googleMsg = errJson.error?.message;
      } catch {
        // Ignore parse failures
      }
      return {
        ok: false,
        status: resp.status,
        errorMessage: googleMsg || `YouTube Data API HTTP ${resp.status}`,
        rawItems: [],
      };
    }

    const data = (await resp.json()) as {
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
      }>;
    };

    return {
      ok: true,
      status: resp.status,
      rawItems: (data.items ?? []).filter((it) => Boolean(it.id?.videoId)),
    };
  };

  try {
    let activeAuthMode: 'oauth' | 'key' = userToken?.accessToken ? 'oauth' : 'key';
    let apiRes = await runDataApiSearch(true, activeAuthMode);

    if (!apiRes.ok && activeAuthMode === 'oauth' && apiKey) {
      activeAuthMode = 'key';
      apiRes = await runDataApiSearch(true, 'key');
    }

    // Retry without strict Music category filter if 0 matches returned
    if (apiRes.ok && apiRes.rawItems.length === 0) {
      apiRes = await runDataApiSearch(false, activeAuthMode);
    }

    if (apiRes.ok && apiRes.rawItems.length > 0) {
      const rawItems = apiRes.rawItems;
      const durations = new Map<string, number | null>();

      const ids = rawItems.map((it) => it.id!.videoId!).join(',');
      const detailsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
      detailsUrl.searchParams.set('part', 'contentDetails');
      detailsUrl.searchParams.set('id', ids);
      const detHeaders: Record<string, string> = { Accept: 'application/json' };
      if (activeAuthMode === 'oauth' && userToken?.accessToken) {
        detHeaders['Authorization'] = `Bearer ${userToken.accessToken}`;
      } else if (apiKey) {
        detailsUrl.searchParams.set('key', apiKey);
      }

      try {
        const detResp = await fetch(detailsUrl.toString(), {
          headers: detHeaders,
          signal: AbortSignal.timeout(6000),
        });
        if (detResp.ok) {
          const detData = (await detResp.json()) as {
            items?: Array<{ id: string; contentDetails?: { duration?: string } }>;
          };
          for (const row of detData.items ?? []) {
            durations.set(row.id, parseIsoDurationToMs(row.contentDetails?.duration));
          }
        }
      } catch {
        // Duration lookup is optional
      }

      const items: TrackItem[] = rawItems.map((it) => {
        const videoId = it.id!.videoId!;
        const thumb =
          it.snippet?.thumbnails?.high?.url ||
          it.snippet?.thumbnails?.medium?.url ||
          it.snippet?.thumbnails?.default?.url;
        return {
          id: `ytm-${videoId}`,
          platform: 'youtube-music',
          title: decodeHtmlEntities(it.snippet?.title || 'Unbekanntes Musikvideo'),
          artist: decodeHtmlEntities(
            (it.snippet?.channelTitle || 'YouTube Music').replace(/\s*-\s*Topic$/i, ''),
          ),
          album: 'YouTube Music',
          coverUrl: sanitizeHttpUrl(thumb),
          releaseDate: it.snippet?.publishedAt ? it.snippet.publishedAt.slice(0, 10) : null,
          durationMs: durations.get(videoId) ?? null,
          externalUrl: `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
          previewUrl: null,
          type: 'song',
        };
      });

      return {
        platform: 'youtube-music',
        status: 'ok',
        items,
        fallbackSearchUrl,
      };
    }

    // Fallback to direct YouTube search results if Data API v3 is disabled/quota-limited/empty
    const publicItems = await searchYouTubePublic(query, Math.min(limit, 14), country);
    if (publicItems.length > 0) {
      return {
        platform: 'youtube-music',
        status: 'ok',
        items: publicItems,
        fallbackSearchUrl,
      };
    }

    if (apiRes.status === 401 && userToken?.accessToken) {
      return {
        platform: 'youtube-music',
        status: 'auth_required',
        message: 'Google / YouTube-Sitzung abgelaufen. Bitte erneut anmelden.',
        items: [],
        fallbackSearchUrl,
      };
    }

    return {
      platform: 'youtube-music',
      status: apiRes.ok ? 'ok' : 'error',
      message: apiRes.errorMessage,
      items: [],
      fallbackSearchUrl,
    };
  } catch (err) {
    try {
      const publicItems = await searchYouTubePublic(query, Math.min(limit, 14), country);
      if (publicItems.length > 0) {
        return {
          platform: 'youtube-music',
          status: 'ok',
          items: publicItems,
          fallbackSearchUrl,
        };
      }
    } catch {
      // Ignore secondary fallback failure
    }
    return {
      platform: 'youtube-music',
      status: 'error',
      message: err instanceof Error ? err.message : 'Verbindung zu YouTube Music fehlgeschlagen',
      items: [],
      fallbackSearchUrl,
    };
  }
}

export async function fetchAppleMusicDiscovery(
  country = 'DE',
): Promise<{ popular: TrackItem[]; newReleases: TrackItem[] }> {
  const [popularRes, newRes] = await Promise.all([
    searchAppleMusic('top hits', 'song', 12, country),
    searchAppleMusic('2026 synthwave electronic indie', 'song', 10, country),
  ]);

  // Also grab a classic fan-favorite like After Dark so the Home page immediately reflects iconic discovery
  const afterDarkRes = await searchAppleMusic('After Dark Mr.Kitty', 'song', 1, country);
  const popularCombined: TrackItem[] = [];
  const seen = new Set<string>();
  for (const track of [...afterDarkRes.items, ...popularRes.items]) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      popularCombined.push(track);
    }
  }

  return {
    popular: popularCombined.slice(0, 10),
    newReleases: newRes.items.slice(0, 10),
  };
}

function isAllowedHost(hostname: string, allowed: string[]): boolean {
  const lower = hostname.toLowerCase();
  return allowed.some((host) => lower === host || lower.endsWith(`.${host}`));
}

function detectPlatformFromUrl(parsed: URL): MusicPlatformId | null {
  const host = parsed.hostname.toLowerCase();
  if (isAllowedHost(host, ['open.spotify.com', 'spotify.com'])) return 'spotify';
  if (isAllowedHost(host, ['soundcloud.com'])) return 'soundcloud';
  if (isAllowedHost(host, ['music.apple.com', 'itunes.apple.com'])) return 'apple-music';
  if (isAllowedHost(host, ['music.youtube.com', 'youtube.com', 'youtu.be'])) return 'youtube-music';
  if (isAllowedHost(host, ['deezer.com'])) return 'deezer';
  if (isAllowedHost(host, ['tidal.com', 'listen.tidal.com'])) return 'tidal';
  return null;
}

interface SoundCloudHydrationTrack {
  id?: number;
  title?: string;
  duration?: number;
  artwork_url?: string | null;
  permalink_url?: string;
  track_authorization?: string;
  user?: { username?: string; avatar_url?: string | null };
  media?: {
    transcodings?: Array<{
      url?: string;
      preset?: string;
      snipped?: boolean;
      format?: { protocol?: string; mime_type?: string };
    }>;
  };
}

let cachedScClientId: { id: string; expiresAt: number } | null = null;
const scStreamCache = new Map<
  string,
  { expiresAt: number; payload: { streamUrl: string; streamType: 'audio' | 'hls'; durationMs: number | null } }
>();

async function extractSoundCloudClientId(html: string): Promise<string | null> {
  if (cachedScClientId && cachedScClientId.expiresAt > Date.now()) {
    return cachedScClientId.id;
  }

  const scriptUrls = Array.from(
    html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s]+\.js/g),
  ).map((m) => m[0]);

  for (const scriptUrl of scriptUrls.slice(-6).reverse()) {
    try {
      const resp = await fetch(scriptUrl, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) continue;
      const js = await resp.text();
      const match = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
      if (match?.[1]) {
        cachedScClientId = { id: match[1], expiresAt: Date.now() + 30 * 60_000 };
        return match[1];
      }
    } catch {
      // Try next script bundle
    }
  }
  return null;
}

async function fetchSoundCloudPageData(
  rawUrl: string,
): Promise<{ html: string; finalUrl: string; sound: SoundCloudHydrationTrack | null } | null> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (!isAllowedHost(parsed.hostname, ['soundcloud.com'])) return null;

  const resp = await fetch(parsed.toString(), {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) return null;

  try {
    const finalParsed = new URL(resp.url);
    if (!isAllowedHost(finalParsed.hostname, ['soundcloud.com'])) return null;
  } catch {
    return null;
  }

  const html = await resp.text();
  const hydMatch = html.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*?\]);<\/script>/);
  let sound: SoundCloudHydrationTrack | null = null;
  if (hydMatch?.[1]) {
    try {
      const hyd = JSON.parse(hydMatch[1]) as Array<{ hydratable?: string; data?: unknown }>;
      const entry = hyd.find((item) => item.hydratable === 'sound');
      if (entry?.data && typeof entry.data === 'object') {
        sound = entry.data as SoundCloudHydrationTrack;
      }
    } catch {
      sound = null;
    }
  }

  return { html, finalUrl: resp.url || parsed.toString(), sound };
}

export async function resolveSoundCloudStream(
  rawUrl: string,
): Promise<{ streamUrl: string; streamType: 'audio' | 'hls'; durationMs: number | null } | null> {
  const key = rawUrl.trim();
  const cached = scStreamCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  try {
    const pageData = await fetchSoundCloudPageData(key);
    if (!pageData?.sound?.media?.transcodings?.length) return null;

    const clientId = await extractSoundCloudClientId(pageData.html);
    if (!clientId) return null;

    const transcodings = pageData.sound.media.transcodings.filter((t) => Boolean(t.url));
    // Prefer progressive MP3 first (works natively in <audio>), then AAC/MP3 HLS (via hls.js)
    const preferred =
      transcodings.find((t) => t.format?.protocol === 'progressive' && !t.snipped) ||
      transcodings.find(
        (t) => t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mp4a') && !t.snipped,
      ) ||
      transcodings.find((t) => t.format?.protocol === 'hls' && !t.snipped) ||
      transcodings.find((t) => t.format?.protocol === 'progressive') ||
      transcodings[0];

    if (!preferred?.url) return null;

    const resolveUrl = new URL(preferred.url);
    resolveUrl.searchParams.set('client_id', clientId);
    if (pageData.sound.track_authorization) {
      resolveUrl.searchParams.set('track_authorization', pageData.sound.track_authorization);
    }

    const streamResp = await fetch(resolveUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!streamResp.ok) return null;

    const streamData = (await streamResp.json()) as { url?: string };
    const streamUrl = sanitizeHttpUrl(streamData.url);
    if (!streamUrl) return null;

    const streamType: 'audio' | 'hls' =
      preferred.format?.protocol === 'progressive' ? 'audio' : 'hls';
    const durationMs =
      typeof pageData.sound.duration === 'number' ? pageData.sound.duration : null;

    const payload = { streamUrl, streamType, durationMs };
    if (scStreamCache.size >= 150) {
      const oldest = scStreamCache.keys().next().value;
      if (oldest) scStreamCache.delete(oldest);
    }
    scStreamCache.set(key, { expiresAt: Date.now() + 3 * 60_000, payload });
    return payload;
  } catch {
    return null;
  }
}

export async function searchDeezer(
  query: string,
  searchType: SearchType,
  limit = 16,
): Promise<PlatformSearchOutcome> {
  const fallbackSearchUrl = buildPlatformFallbackSearchUrl('deezer', query);
  const endpoint =
    searchType === 'album'
      ? 'https://api.deezer.com/search/album'
      : searchType === 'artist'
        ? 'https://api.deezer.com/search/artist'
        : 'https://api.deezer.com/search/track';

  try {
    const url = new URL(endpoint);
    url.searchParams.set('q', query);
    url.searchParams.set('limit', String(Math.min(limit, 25)));

    const resp = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      return {
        platform: 'deezer',
        status: 'error',
        message: `Deezer API HTTP ${resp.status}`,
        items: [],
        fallbackSearchUrl,
      };
    }

    const data = (await resp.json()) as {
      data?: Array<{
        id: number;
        title?: string;
        name?: string;
        duration?: number;
        explicit_lyrics?: boolean;
        link?: string;
        preview?: string;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string; cover_medium?: string };
        cover_big?: string;
        cover_medium?: string;
        picture_big?: string;
        picture_medium?: string;
      }>;
    };

    const items: TrackItem[] = (data.data ?? []).map((row) => {
      if (searchType === 'album') {
        return {
          id: `deezer-album-${row.id}`,
          platform: 'deezer',
          title: row.title || 'Album',
          artist: row.artist?.name || 'Deezer',
          album: row.title || 'Album',
          coverUrl: sanitizeHttpUrl(row.cover_big || row.cover_medium),
          releaseDate: null,
          durationMs: null,
          externalUrl: sanitizeHttpUrl(row.link) || fallbackSearchUrl,
          previewUrl: null,
          type: 'album',
        };
      }
      if (searchType === 'artist') {
        return {
          id: `deezer-artist-${row.id}`,
          platform: 'deezer',
          title: row.name || 'Künstler',
          artist: row.name || 'Deezer',
          album: 'Künstlerprofil',
          coverUrl: sanitizeHttpUrl(row.picture_big || row.picture_medium),
          releaseDate: null,
          durationMs: null,
          externalUrl: sanitizeHttpUrl(row.link) || fallbackSearchUrl,
          previewUrl: null,
          type: 'artist',
        };
      }
      return {
        id: `deezer-track-${row.id}`,
        platform: 'deezer',
        title: row.title || 'Deezer Titel',
        artist: row.artist?.name || 'Unbekannter Künstler',
        album: row.album?.title || 'Single',
        coverUrl: sanitizeHttpUrl(row.album?.cover_big || row.album?.cover_medium),
        releaseDate: null,
        durationMs: typeof row.duration === 'number' ? row.duration * 1000 : null,
        externalUrl: sanitizeHttpUrl(row.link) || fallbackSearchUrl,
        previewUrl: sanitizeHttpUrl(row.preview),
        type: 'song',
        explicit: Boolean(row.explicit_lyrics),
      };
    });

    return {
      platform: 'deezer',
      status: 'ok',
      items,
      fallbackSearchUrl,
    };
  } catch (err) {
    return {
      platform: 'deezer',
      status: 'error',
      message: err instanceof Error ? err.message : 'Verbindung zu Deezer fehlgeschlagen',
      items: [],
      fallbackSearchUrl,
    };
  }
}

export async function fetchDeezerDiscovery(): Promise<{
  popular: TrackItem[];
  newReleases: TrackItem[];
}> {
  const [chartResp, synthResp] = await Promise.all([
    fetch('https://api.deezer.com/chart/0/tracks?limit=10', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null),
    searchDeezer('After Dark Mr.Kitty', 'song', 4),
  ]);

  const popular: TrackItem[] = [...synthResp.items.slice(0, 1)];
  if (chartResp?.ok) {
    const data = (await chartResp.json()) as {
      data?: Array<{
        id: number;
        title?: string;
        duration?: number;
        link?: string;
        preview?: string;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string; cover_medium?: string };
      }>;
    };
    for (const row of data.data ?? []) {
      popular.push({
        id: `deezer-track-${row.id}`,
        platform: 'deezer',
        title: row.title || 'Deezer Titel',
        artist: row.artist?.name || 'Unbekannter Künstler',
        album: row.album?.title || 'Chart',
        coverUrl: sanitizeHttpUrl(row.album?.cover_big || row.album?.cover_medium),
        releaseDate: null,
        durationMs: typeof row.duration === 'number' ? row.duration * 1000 : null,
        externalUrl:
          sanitizeHttpUrl(row.link) || buildPlatformFallbackSearchUrl('deezer', row.title || ''),
        previewUrl: sanitizeHttpUrl(row.preview),
        type: 'song',
      });
    }
  }

  const newRes = await searchDeezer('electronic indie 2026', 'song', 10);
  return {
    popular: popular.slice(0, 10),
    newReleases: newRes.items.slice(0, 10),
  };
}

export async function searchTidal(
  query: string,
  userToken: ProviderTokenRecord | null,
  country = 'DE',
  limit = 12,
): Promise<PlatformSearchOutcome> {
  const fallbackSearchUrl = buildPlatformFallbackSearchUrl('tidal', query);
  const clientId = process.env['TIDAL_CLIENT_ID'] || '';
  const clientSecret = process.env['TIDAL_CLIENT_SECRET'] || '';

  if (!userToken?.accessToken) {
    if (!clientId || !clientSecret) {
      return {
        platform: 'tidal',
        status: 'unconfigured',
        message: 'Tidal-Suche ist aktuell nicht eingerichtet.',
        items: [],
        fallbackSearchUrl,
      };
    }
    return {
      platform: 'tidal',
      status: 'auth_required',
      message: 'Bitte Tidal-Konto unter Connected Platforms verbinden.',
      items: [],
      fallbackSearchUrl,
    };
  }

  try {
    const url = new URL(`https://openapi.tidal.com/v2/searchresults/${encodeURIComponent(query)}`);
    url.searchParams.set('countryCode', country);
    url.searchParams.set('include', 'tracks');

    const resp = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${userToken.accessToken}`,
        Accept: 'application/vnd.api+json',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (resp.status === 401) {
      return {
        platform: 'tidal',
        status: 'auth_required',
        message: 'Tidal-Sitzung abgelaufen. Bitte erneut anmelden.',
        items: [],
        fallbackSearchUrl,
      };
    }

    if (!resp.ok) {
      return {
        platform: 'tidal',
        status: 'error',
        message: `Tidal API HTTP ${resp.status}`,
        items: [],
        fallbackSearchUrl,
      };
    }

    const data = (await resp.json()) as {
      included?: Array<{
        id: string;
        type: string;
        attributes?: {
          title?: string;
          duration?: string;
          explicit?: boolean;
          externalLinks?: Array<{ href?: string }>;
        };
      }>;
    };

    const items: TrackItem[] = (data.included ?? [])
      .filter((entry) => entry.type === 'tracks')
      .slice(0, limit)
      .map((tr) => ({
        id: `tidal-track-${tr.id}`,
        platform: 'tidal',
        title: tr.attributes?.title || 'Tidal Track',
        artist: 'Tidal',
        album: 'Tidal',
        coverUrl: null,
        releaseDate: null,
        durationMs: parseIsoDurationToMs(tr.attributes?.duration),
        externalUrl:
          sanitizeHttpUrl(tr.attributes?.externalLinks?.[0]?.href) ||
          `https://listen.tidal.com/track/${encodeURIComponent(tr.id)}`,
        previewUrl: null,
        type: 'song',
        explicit: Boolean(tr.attributes?.explicit),
      }));

    return {
      platform: 'tidal',
      status: 'ok',
      items,
      fallbackSearchUrl,
    };
  } catch (err) {
    return {
      platform: 'tidal',
      status: 'error',
      message: err instanceof Error ? err.message : 'Verbindung zu Tidal fehlgeschlagen',
      items: [],
      fallbackSearchUrl,
    };
  }
}

export async function resolveMusicLink(
  rawUrl: string,
): Promise<{ ok: true; track: TrackItem } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Bitte gib eine gültige URL ein.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Nur HTTP/HTTPS-Links werden unterstützt.' };
  }

  const platform = detectPlatformFromUrl(parsed);
  if (!platform) {
    return {
      ok: false,
      error:
        'Unterstützte Links: Spotify, SoundCloud, Apple Music, YouTube Music, Deezer oder Tidal.',
    };
  }

  // Normalize to clean HTTPS URL string
  const cleanUrl = parsed.toString();

  try {
    if (platform === 'spotify') {
      const oembedUrl = new URL('https://open.spotify.com/oembed');
      oembedUrl.searchParams.set('url', cleanUrl);
      const resp = await fetch(oembedUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return {
          ok: false,
          error: 'Spotify-Link konnte nicht geladen werden. Prüfe, ob der Link öffentlich ist.',
        };
      }
      const data = (await resp.json()) as {
        title?: string;
        thumbnail_url?: string;
        provider_name?: string;
      };
      const rawTitle = data.title || 'Spotify Titel';
      const parts = rawTitle.split(/\s+[–-]\s+/);
      const title = parts[0]?.trim() || rawTitle;
      const artist = parts.length > 1 ? parts.slice(1).join(' – ').trim() : 'Spotify';
      const idSlug = parsed.pathname.split('/').filter(Boolean).pop() || Date.now().toString(36);

      return {
        ok: true,
        track: {
          id: `spotify-link-${idSlug}`,
          platform: 'spotify',
          title,
          artist,
          album: 'Spotify',
          coverUrl: sanitizeHttpUrl(data.thumbnail_url),
          releaseDate: null,
          durationMs: null,
          externalUrl: cleanUrl,
          previewUrl: null,
          type: 'song',
        },
      };
    }

    if (platform === 'soundcloud') {
      const pageData = await fetchSoundCloudPageData(cleanUrl);
      const s = pageData?.sound;
      if (s?.title) {
        const rawTitle = s.title.trim();
        const rawArt = s.artwork_url || s.user?.avatar_url || '';
        const coverUrl = sanitizeHttpUrl(rawArt.replace('-large.', '-t500x500.'));
        const finalPermalink = sanitizeHttpUrl(s.permalink_url) || pageData?.finalUrl || cleanUrl;
        const idSlug = s.id
          ? String(s.id)
          : parsed.pathname.replace(/[^a-z0-9]+/gi, '-').slice(0, 48);

        return {
          ok: true,
          track: {
            id: `sc-link-${idSlug || Date.now().toString(36)}`,
            platform: 'soundcloud',
            title: rawTitle || 'SoundCloud Track',
            artist: s.user?.username?.trim() || 'SoundCloud',
            album: 'SoundCloud',
            coverUrl,
            releaseDate: null,
            durationMs: typeof s.duration === 'number' ? s.duration : null,
            externalUrl: finalPermalink,
            previewUrl: null,
            type: 'song',
          },
        };
      }

      const oembedUrl = new URL('https://soundcloud.com/oembed');
      oembedUrl.searchParams.set('format', 'json');
      oembedUrl.searchParams.set('url', pageData?.finalUrl || cleanUrl);
      const resp = await fetch(oembedUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return {
          ok: false,
          error: 'SoundCloud-Link konnte nicht geladen werden. Prüfe, ob der Track öffentlich ist.',
        };
      }
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      let title = data.title || 'SoundCloud Track';
      const artist = data.author_name || 'SoundCloud';
      const byMatch = title.match(/^(.*)\s+by\s+(.+)$/i);
      if (byMatch && byMatch[1]) {
        title = byMatch[1].trim();
      }
      const idSlug = `${parsed.pathname.replace(/[^a-z0-9]+/gi, '-').slice(0, 48)}`;

      return {
        ok: true,
        track: {
          id: `sc-link-${idSlug || Date.now().toString(36)}`,
          platform: 'soundcloud',
          title,
          artist,
          album: 'SoundCloud',
          coverUrl: sanitizeHttpUrl(data.thumbnail_url),
          releaseDate: null,
          durationMs: null,
          externalUrl: pageData?.finalUrl || cleanUrl,
          previewUrl: null,
          type: 'song',
        },
      };
    }

    if (platform === 'youtube-music') {
      const videoId =
        parsed.searchParams.get('v') ||
        (parsed.hostname.includes('youtu.be') ? parsed.pathname.slice(1).split('/')[0] : '');
      const canonicalWatchUrl = videoId
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
        : cleanUrl;
      const musicUrl = videoId
        ? `https://music.youtube.com/watch?v=${encodeURIComponent(videoId)}`
        : cleanUrl;

      const oembedUrl = new URL('https://www.youtube.com/oembed');
      oembedUrl.searchParams.set('format', 'json');
      oembedUrl.searchParams.set('url', canonicalWatchUrl);
      const resp = await fetch(oembedUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return {
          ok: false,
          error: 'YouTube-Music-Link konnte nicht geladen werden.',
        };
      }
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      const cleanArtist = (data.author_name || 'YouTube Music').replace(/\s*-\s*Topic$/i, '');

      return {
        ok: true,
        track: {
          id: `ytm-link-${videoId || Date.now().toString(36)}`,
          platform: 'youtube-music',
          title: data.title || 'YouTube Music Titel',
          artist: cleanArtist,
          album: 'YouTube Music',
          coverUrl: sanitizeHttpUrl(data.thumbnail_url),
          releaseDate: null,
          durationMs: null,
          externalUrl: musicUrl,
          previewUrl: null,
          type: 'song',
        },
      };
    }

    if (platform === 'deezer') {
      const trackId = parsed.pathname.match(/\/track\/(\d+)/)?.[1];
      if (!trackId) {
        return { ok: false, error: 'Keine Track-ID im Deezer-Link gefunden.' };
      }
      const resp = await fetch(`https://api.deezer.com/track/${encodeURIComponent(trackId)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) {
        return { ok: false, error: 'Deezer-Link konnte nicht geladen werden.' };
      }
      const row = (await resp.json()) as {
        id?: number;
        title?: string;
        duration?: number;
        link?: string;
        preview?: string;
        artist?: { name?: string };
        album?: { title?: string; cover_big?: string; cover_medium?: string };
        error?: unknown;
      };
      if (!row.title || row.error) {
        return { ok: false, error: 'Kein passender Deezer-Track gefunden.' };
      }
      return {
        ok: true,
        track: {
          id: `deezer-track-${row.id ?? trackId}`,
          platform: 'deezer',
          title: row.title,
          artist: row.artist?.name || 'Deezer',
          album: row.album?.title || 'Single',
          coverUrl: sanitizeHttpUrl(row.album?.cover_big || row.album?.cover_medium),
          releaseDate: null,
          durationMs: typeof row.duration === 'number' ? row.duration * 1000 : null,
          externalUrl: sanitizeHttpUrl(row.link) || cleanUrl,
          previewUrl: sanitizeHttpUrl(row.preview),
          type: 'song',
        },
      };
    }

    if (platform === 'tidal') {
      const trackId = parsed.pathname.match(/\/track\/(\d+)/)?.[1];
      if (!trackId) {
        return { ok: false, error: 'Keine Track-ID im Tidal-Link gefunden.' };
      }
      return {
        ok: true,
        track: {
          id: `tidal-link-${trackId}`,
          platform: 'tidal',
          title: `Tidal Track #${trackId}`,
          artist: 'Tidal',
          album: 'Tidal',
          coverUrl: null,
          releaseDate: null,
          durationMs: null,
          externalUrl: `https://listen.tidal.com/track/${trackId}`,
          previewUrl: null,
          type: 'song',
        },
      };
    }

    // Apple Music lookup via official iTunes Lookup API
    const trackId = parsed.searchParams.get('i') || parsed.pathname.match(/\/(\d+)(?:\/|$)/)?.[1];
    if (!trackId || !/^\d+$/.test(trackId)) {
      return {
        ok: false,
        error: 'Keine Song-ID im Apple-Music-Link gefunden.',
      };
    }

    const lookupUrl = new URL('https://itunes.apple.com/lookup');
    lookupUrl.searchParams.set('id', trackId);
    lookupUrl.searchParams.set('entity', 'song');
    const resp = await fetch(lookupUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return {
        ok: false,
        error: 'Apple-Music-Link konnte nicht aufgelöst werden.',
      };
    }
    const data = (await resp.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        collectionName?: string;
        artistName?: string;
        artworkUrl100?: string;
        releaseDate?: string;
        trackTimeMillis?: number;
        trackViewUrl?: string;
        previewUrl?: string;
        wrapperType?: string;
      }>;
    };
    const row = (data.results ?? []).find((r) => r.trackName) || data.results?.[0];
    if (!row || !row.trackName) {
      return {
        ok: false,
        error: 'Kein passender Song für diesen Apple-Music-Link gefunden.',
      };
    }

    return {
      ok: true,
      track: {
        id: `apple-${row.trackId ?? trackId}`,
        platform: 'apple-music',
        title: row.trackName,
        artist: row.artistName || 'Apple Music',
        album: row.collectionName || 'Single',
        coverUrl: sanitizeHttpUrl(row.artworkUrl100?.replace('100x100bb', '600x600bb')),
        releaseDate: row.releaseDate ? row.releaseDate.slice(0, 10) : null,
        durationMs: typeof row.trackTimeMillis === 'number' ? row.trackTimeMillis : null,
        externalUrl: sanitizeHttpUrl(row.trackViewUrl) || cleanUrl,
        previewUrl: sanitizeHttpUrl(row.previewUrl),
        type: 'song',
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Link konnte nicht verarbeitet werden.',
    };
  }
}

export interface TasteSeed {
  title: string;
  artist: string;
  album?: string;
  platform?: MusicPlatformId;
  weight?: number;
}

export interface QueueRecommendationResult {
  tracks: TrackItem[];
  topArtists: string[];
  relatedArtists: string[];
  mode: 'personalized' | 'discovery';
}

const GENERIC_ARTIST_NAMES = new Set([
  'unbekannter künstler',
  'unknown artist',
  'spotify',
  'soundcloud',
  'youtube music',
  'apple music',
  'deezer',
  'tidal',
  'various artists',
]);

function extractPrimaryArtist(rawArtist: string): string {
  const cleaned = rawArtist
    .replace(/\s*-\s*topic$/i, '')
    .split(/\s*(?:,|&|feat\.|ft\.|featuring|×| x )\s*/i)[0]
    ?.trim();
  return cleaned || rawArtist.trim();
}

function buildTrackDedupKey(title: string, artist: string): string {
  const t = normalizeMatchText(title);
  const a = normalizeMatchText(extractPrimaryArtist(artist));
  return `${t}::${a}`;
}

function shuffleArray<T>(list: T[]): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function fetchRelatedArtistsViaDeezer(artistName: string): Promise<string[]> {
  if (!artistName.trim()) return [];
  try {
    const searchUrl = new URL('https://api.deezer.com/search/artist');
    searchUrl.searchParams.set('q', artistName);
    searchUrl.searchParams.set('limit', '2');
    const searchResp = await fetch(searchUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!searchResp.ok) return [];
    const searchData = (await searchResp.json()) as {
      data?: Array<{ id?: number; name?: string }>;
    };
    const artistId = searchData.data?.[0]?.id;
    if (!artistId) return [];

    const relResp = await fetch(
      `https://api.deezer.com/artist/${encodeURIComponent(String(artistId))}/related?limit=8`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!relResp.ok) return [];
    const relData = (await relResp.json()) as {
      data?: Array<{ name?: string }>;
    };
    return (relData.data ?? [])
      .map((a) => a.name?.trim() || '')
      .filter((name) => name.length > 1 && !GENERIC_ARTIST_NAMES.has(name.toLowerCase()));
  } catch {
    return [];
  }
}

export async function recommendQueueTracks(params: {
  seeds: TasteSeed[];
  recentSearches: string[];
  excludeKeys: string[];
  negativeArtists?: string[];
  enabledPlatforms: MusicPlatformId[];
  country: string;
  count?: number;
  tokens: {
    spotify: ProviderTokenRecord | null;
    soundcloud: ProviderTokenRecord | null;
    youtube: ProviderTokenRecord | null;
  };
}): Promise<QueueRecommendationResult> {
  const targetCount = Math.min(16, Math.max(3, params.count ?? 8));
  const country = /^[A-Z]{2}$/.test(params.country.toUpperCase())
    ? params.country.toUpperCase()
    : 'DE';

  // 1. Build weighted artist affinity profile from listening history, favorites, playlists & active track
  const artistScores = new Map<string, { display: string; score: number }>();
  const seedKeys = new Set<string>();

  for (const seed of params.seeds) {
    if (!seed.title || !seed.artist) continue;
    seedKeys.add(buildTrackDedupKey(seed.title, seed.artist));
    const primary = extractPrimaryArtist(seed.artist);
    const norm = primary.toLowerCase();
    if (!norm || norm.length < 2 || GENERIC_ARTIST_NAMES.has(norm)) continue;
    const w = typeof seed.weight === 'number' && seed.weight > 0 ? seed.weight : 1;
    const existing = artistScores.get(norm);
    if (existing) {
      existing.score += w;
    } else {
      artistScores.set(norm, { display: primary, score: w });
    }
  }

  const rankedArtists = Array.from(artistScores.values())
    .sort((a, b) => b.score - a.score)
    .map((a) => a.display);

  const topArtists = rankedArtists.slice(0, 5);
  const cleanSearches = params.recentSearches
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 80)
    .slice(0, 4);

  const excluded = new Set(params.excludeKeys.map((k) => k.toLowerCase()));
  const negativeArtistNorms = new Set(
    (params.negativeArtists ?? [])
      .map((a) => normalizeMatchText(extractPrimaryArtist(a)))
      .filter((a) => a.length >= 2),
  );

  // Pick enabled playable platforms (prefer user's enabled sources; keep apple-music fallback if needed)
  const enabledSet = new Set<MusicPlatformId>(
    params.enabledPlatforms.filter((p) => p !== 'deezer' && p !== 'tidal'),
  );
  if (enabledSet.size === 0) enabledSet.add('apple-music');

  // 2. Discover related artists from the user's top favorite/played artists
  const relatedLists = await Promise.all(
    topArtists.slice(0, 3).map((artist) => fetchRelatedArtistsViaDeezer(artist)),
  );
  const topArtistNorms = new Set(topArtists.map((a) => a.toLowerCase()));
  const relatedArtistsPool: string[] = [];
  const seenRelated = new Set<string>();
  for (const list of relatedLists) {
    for (const rel of list) {
      const norm = rel.toLowerCase();
      const relNormMatch = normalizeMatchText(extractPrimaryArtist(rel));
      if (
        seenRelated.has(norm) ||
        topArtistNorms.has(norm) ||
        negativeArtistNorms.has(relNormMatch)
      ) {
        continue;
      }
      seenRelated.add(norm);
      relatedArtistsPool.push(rel);
    }
  }
  const pickedRelated = shuffleArray(relatedArtistsPool).slice(0, 4);
  const pickedTopArtists = shuffleArray(topArtists).slice(0, 2);
  const pickedSearch = shuffleArray(cleanSearches).slice(0, 1);

  const querySpecs: Array<{ query: string; source: 'related' | 'favorite' | 'search' }> = [
    ...pickedRelated.map((q) => ({ query: q, source: 'related' as const })),
    ...pickedTopArtists.map((q) => ({ query: q, source: 'favorite' as const })),
    ...pickedSearch.map((q) => ({ query: q, source: 'search' as const })),
  ].slice(0, 6);

  const candidates: Array<{ track: TrackItem; boost: number }> = [];

  if (querySpecs.length > 0) {
    const searchTasks = querySpecs.map(async (spec) => {
      const perQueryResults: TrackItem[] = [];
      const platformCalls: Array<Promise<PlatformSearchOutcome>> = [];

      if (enabledSet.has('apple-music')) {
        platformCalls.push(searchAppleMusic(spec.query, 'song', 8, country));
      }
      if (enabledSet.has('youtube-music') && (params.tokens.youtube || process.env['YOUTUBE_API_KEY'])) {
        platformCalls.push(searchYouTubeMusic(spec.query, params.tokens.youtube, 6, country));
      }
      if (enabledSet.has('spotify') && (params.tokens.spotify || (process.env['SPOTIFY_CLIENT_ID'] && process.env['SPOTIFY_CLIENT_SECRET']))) {
        platformCalls.push(searchSpotify(spec.query, 'song', params.tokens.spotify, 6));
      }
      if (enabledSet.has('soundcloud')) {
        platformCalls.push(searchSoundCloud(spec.query, params.tokens.soundcloud, 6));
      }

      if (platformCalls.length === 0) {
        platformCalls.push(searchAppleMusic(spec.query, 'song', 8, country));
      }

      const outcomes = await Promise.all(platformCalls);
      for (const outcome of outcomes) {
        if (outcome.status === 'ok') {
          perQueryResults.push(...outcome.items);
        }
      }

      const boost = spec.source === 'related' ? 3 : spec.source === 'favorite' ? 2 : 1;
      for (const tr of perQueryResults) {
        if (tr.type !== 'song') continue;
        candidates.push({ track: tr, boost });
      }
    });

    await Promise.all(searchTasks);
  }

  // Cold-start or sparse results fallback: pull live discovery catalog
  if (candidates.length < targetCount) {
    const disc = await fetchAppleMusicDiscovery(country);
    for (const tr of [...disc.popular, ...disc.newReleases]) {
      candidates.push({ track: tr, boost: 0 });
    }
  }

  // 3. Score, deduplicate, filter out queued/seed duplicates, and keep variety per artist
  const bestByKey = new Map<string, { track: TrackItem; score: number }>();

  for (const { track, boost } of candidates) {
    const dedupKey = buildTrackDedupKey(track.title, track.artist);
    if (!dedupKey || dedupKey === '::') continue;
    if (excluded.has(dedupKey) || excluded.has(track.id.toLowerCase())) continue;

    const candidateArtistNorm = normalizeMatchText(extractPrimaryArtist(track.artist));
    if (negativeArtistNorms.has(candidateArtistNorm)) continue;

    // Prefer tracks the user has NOT already saved/played as exact seeds
    const isExactSeed = seedKeys.has(dedupKey);
    let playability = 0;
    if (track.platform === 'spotify' && params.tokens.spotify) playability += 4;
    else if (track.platform === 'youtube-music') playability += 3;
    else if (track.previewUrl) playability += 3;
    else if (track.platform === 'soundcloud') playability += 2;

    const score =
      boost * 2 +
      playability +
      (isExactSeed ? -6 : 3) +
      Math.random() * 2.5;

    const existing = bestByKey.get(dedupKey);
    if (!existing || score > existing.score) {
      bestByKey.set(dedupKey, { track, score });
    }
  }

  // Sort by randomized taste score, then enforce max 2 songs per artist for lively variety
  const sorted = Array.from(bestByKey.values()).sort((a, b) => b.score - a.score);
  const picked: TrackItem[] = [];
  const artistCap = new Map<string, number>();

  for (const entry of sorted) {
    const artistKey = normalizeMatchText(extractPrimaryArtist(entry.track.artist));
    const countForArtist = artistCap.get(artistKey) ?? 0;
    if (countForArtist >= 2 && sorted.length > targetCount * 2) continue;
    picked.push(entry.track);
    artistCap.set(artistKey, countForArtist + 1);
    if (picked.length >= targetCount) break;
  }

  return {
    tracks: shuffleArray(picked),
    topArtists,
    relatedArtists: pickedRelated,
    mode: topArtists.length > 0 ? 'personalized' : 'discovery',
  };
}

