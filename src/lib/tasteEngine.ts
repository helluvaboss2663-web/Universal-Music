import type {
  MusicPlatformId,
  PlayedTrackEntry,
  Playlist,
  SwipeEntry,
  TrackBehaviorStat,
  TrackItem,
} from '../types';

export interface TasteSeedInput {
  title: string;
  artist: string;
  album?: string;
  platform?: MusicPlatformId;
  weight: number;
}

export interface TasteProfileSummary {
  likesCount: number;
  playsCount: number;
  skipsCount: number;
  repeatsCount: number;
  playlistTracksCount: number;
  loveSwipesCount: number;
  hateSwipesCount: number;
  topArtists: string[];
}

export interface BuiltTasteProfile {
  seeds: TasteSeedInput[];
  negativeArtists: string[];
  excludeKeys: string[];
  summary: TasteProfileSummary;
}

export function buildClientDedupKey(title: string, artist: string): string {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/[^a-z0-9äöüß]+/gi, ' ')
      .trim();
  const primaryArtist = artist.split(/\s*(?:,|&|feat\.|ft\.)\s*/i)[0] || artist;
  return `${clean(title)}::${clean(primaryArtist)}`;
}

function normalizePrimaryArtist(artist: string): { key: string; display: string } {
  const display = (artist.split(/\s*(?:,|&|feat\.|ft\.)\s*/i)[0] || artist).trim();
  const key = display
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/gi, ' ')
    .trim();
  return { key, display };
}

export function buildTasteProfile(params: {
  favorites: TrackItem[];
  recentlyPlayed: PlayedTrackEntry[];
  playlists: Playlist[];
  behaviorStats: Record<string, TrackBehaviorStat>;
  swipes: Record<string, SwipeEntry>;
  currentTrack?: TrackItem | null;
  extraExcludeKeys?: string[];
  excludeSwiped?: boolean;
}): BuiltTasteProfile {
  const artistScores = new Map<string, { display: string; score: number }>();
  const artistNegScores = new Map<string, { display: string; score: number }>();
  const trackWeights = new Map<string, { track: TrackItem; weight: number }>();
  const excludeSet = new Set<string>(params.extraExcludeKeys ?? []);

  const addPositive = (track: TrackItem, weight: number) => {
    if (!track.title || !track.artist || weight <= 0) return;
    const prev = trackWeights.get(track.id);
    if (prev) {
      prev.weight = Math.min(20, prev.weight + weight);
    } else {
      trackWeights.set(track.id, { track, weight });
    }
    const { key, display } = normalizePrimaryArtist(track.artist);
    if (key.length >= 2) {
      const existing = artistScores.get(key);
      if (existing) existing.score += weight;
      else artistScores.set(key, { display, score: weight });
    }
  };

  const addNegative = (track: TrackItem, penalty: number) => {
    if (!track.title || !track.artist || penalty <= 0) return;
    const { key, display } = normalizePrimaryArtist(track.artist);
    if (key.length >= 2) {
      const existing = artistNegScores.get(key);
      if (existing) existing.score += penalty;
      else artistNegScores.set(key, { display, score: penalty });
    }
  };

  if (params.currentTrack) {
    addPositive(params.currentTrack, 4);
  }

  // 1. Likes / Favorites
  for (const fav of params.favorites.slice(0, 40)) {
    addPositive(fav, 5);
  }

  // 2. Hate or Love swipes
  let loveSwipesCount = 0;
  let hateSwipesCount = 0;
  for (const entry of Object.values(params.swipes)) {
    if (params.excludeSwiped) {
      excludeSet.add(entry.track.id.toLowerCase());
      excludeSet.add(buildClientDedupKey(entry.track.title, entry.track.artist));
    }
    if (entry.verdict === 'love') {
      loveSwipesCount += 1;
      addPositive(entry.track, 6);
    } else {
      hateSwipesCount += 1;
      excludeSet.add(entry.track.id.toLowerCase());
      excludeSet.add(buildClientDedupKey(entry.track.title, entry.track.artist));
      addNegative(entry.track, 5);
    }
  }

  // 3. Playlists
  let playlistTracksCount = 0;
  for (const pl of params.playlists) {
    for (const tr of pl.tracks.slice(0, 20)) {
      playlistTracksCount += 1;
      addPositive(tr, 3);
    }
  }

  // 4. Recently played
  params.recentlyPlayed.slice(0, 25).forEach((entry, idx) => {
    addPositive(entry.track, idx < 8 ? 2.5 : 1.5);
  });

  // 5. Listening frequency (playCount), Skip behavior (skipCount), Repeats (repeatCount)
  let playsCount = 0;
  let skipsCount = 0;
  let repeatsCount = 0;
  for (const stat of Object.values(params.behaviorStats)) {
    playsCount += stat.playCount;
    skipsCount += stat.skipCount;
    repeatsCount += stat.repeatCount;

    if (stat.playCount > 0) {
      addPositive(stat.track, Math.min(5, stat.playCount * 1.2));
    }
    if (stat.repeatCount > 0) {
      addPositive(stat.track, Math.min(8, stat.repeatCount * 2.2));
    }
    if (stat.skipCount > 0) {
      addNegative(stat.track, Math.min(6, stat.skipCount * 1.8));
      // Frequently skipped tracks are excluded from recommendations & swipe deck
      if (stat.skipCount >= 2 && stat.skipCount >= stat.playCount) {
        excludeSet.add(stat.track.id.toLowerCase());
        excludeSet.add(buildClientDedupKey(stat.track.title, stat.track.artist));
      }
    }
  }

  // Net artist scores (penalize heavily skipped / hated artists unless strongly loved)
  const negativeArtists: string[] = [];
  for (const [key, neg] of artistNegScores.entries()) {
    const pos = artistScores.get(key)?.score ?? 0;
    if (neg.score > pos * 0.9 && neg.score >= 3) {
      negativeArtists.push(neg.display);
      artistScores.delete(key);
    } else if (artistScores.has(key)) {
      artistScores.get(key)!.score = Math.max(0.5, pos - neg.score * 0.5);
    }
  }

  const topArtists = Array.from(artistScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((a) => a.display);

  const negativeArtistNormSet = new Set(
    negativeArtists.map((a) => normalizePrimaryArtist(a).key),
  );

  const seeds: TasteSeedInput[] = Array.from(trackWeights.values())
    .filter((item) => {
      const { key } = normalizePrimaryArtist(item.track.artist);
      return !negativeArtistNormSet.has(key);
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 55)
    .map(({ track, weight }) => ({
      title: track.title,
      artist: track.artist,
      album: track.album,
      platform: track.platform,
      weight: Math.round(weight * 10) / 10,
    }));

  return {
    seeds,
    negativeArtists: negativeArtists.slice(0, 30),
    excludeKeys: Array.from(excludeSet).slice(0, 220),
    summary: {
      likesCount: params.favorites.length,
      playsCount,
      skipsCount,
      repeatsCount,
      playlistTracksCount,
      loveSwipesCount,
      hateSwipesCount,
      topArtists,
    },
  };
}
