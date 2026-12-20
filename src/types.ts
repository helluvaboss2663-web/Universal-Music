export type MusicPlatformId =
  | 'apple-music'
  | 'spotify'
  | 'soundcloud'
  | 'youtube-music'
  | 'deezer'
  | 'tidal';
export type SearchType = 'all' | 'song' | 'album' | 'artist';
export type NavPage =
  | 'home'
  | 'hate-or-love'
  | 'search'
  | 'library'
  | 'appearance'
  | 'settings';

export type HomeLayoutMode = 'editorial' | 'grid' | 'compact' | 'showcase';

export type Language = 'de' | 'en';
export type ThemeMode = 'dark' | 'light';
export type BgSizeMode = 'cover' | 'contain' | 'auto';
export type BgPositionMode =
  | 'center'
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'top left'
  | 'top right'
  | 'bottom left'
  | 'bottom right';

export type ConnectionState = 'connected' | 'disconnected' | 'auth_required' | 'error';

export interface PlatformAccountInfo {
  status: ConnectionState;
  mode?: string;
  displayName: string | null;
  avatarUrl?: string | null;
  profileUrl?: string | null;
  configured: boolean;
  oauthConfigured?: boolean;
  isPremium?: boolean | null;
  detail: string;
  developerInfo?: {
    envVars: string[];
    developerUrl: string;
  } | null;
}

export interface AccountsStatusResponse {
  redirectUri: string | null;
  oauthStartOrigin?: string | null;
  adminUnlocked?: boolean;
  platforms: Partial<Record<MusicPlatformId, PlatformAccountInfo>>;
}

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

export interface PlatformOutcome {
  platform: MusicPlatformId;
  status: 'ok' | 'unconfigured' | 'auth_required' | 'error';
  message?: string;
  count: number;
  fallbackSearchUrl: string;
}

export interface SearchResponse {
  query: string;
  type: SearchType;
  outcomes: PlatformOutcome[];
  items: TrackItem[];
  grouped: GroupedTrack[];
}

export interface Playlist {
  id: string;
  name: string;
  coverUrl?: string | null;
  createdAt: string;
  tracks: TrackItem[];
}

export interface RecentWallpaperEntry {
  id: string;
  source: 'preset' | 'custom';
  presetId?: string | null;
  customBlobId?: string | null;
  label: string;
  usedAt: string;
}

export interface AppearanceSettings {
  themeId: string;
  themeMode: ThemeMode;
  accentColor: string;
  panelOpacity: number; // 0.15 - 0.96
  glassEnabled: boolean;
  borderRadius: number; // 0 - 24
  wallpaperSource: 'none' | 'preset' | 'custom';
  wallpaperPresetId: string | null;
  wallpaperSize: BgSizeMode;
  wallpaperPosition: BgPositionMode;
  wallpaperOffsetX: number; // 0 - 100 %
  wallpaperOffsetY: number; // 0 - 100 %
  wallpaperZoom: number; // 50 - 250 %
  wallpaperBlur: number; // 0 - 32 px
  wallpaperBrightness: number; // 20 - 150 %
  wallpaperCustomName: string | null;
  homeLayout: HomeLayoutMode;
  homeColumns: 3 | 4 | 5 | 6;
  homeShowRecentlyPlayed: boolean;
  homeShowRecentSearches: boolean;
  homeShowPopular: boolean;
  homeShowNewReleases: boolean;
  homeShowFavorites: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type AudioQuality = 'low' | 'normal' | 'high' | 'very_high' | 'lossless';

export interface AudioSettings {
  volume: number; // 0 - 1
  muted: boolean;
  autoPlayNext: boolean;
  country: string;
  boostPlus: boolean;
  audioQuality?: AudioQuality;
  eqEnabled?: boolean;
  eqPreset?: string;
  eqBands?: number[]; // 10-band dB gains (-12 to +12)
  showYoutubeVideo?: boolean;
  shuffle?: boolean;
  repeatMode?: RepeatMode;
  autoQueueRecommendations?: boolean;
}

export interface SavedSearchEntry {
  id: string;
  query: string;
  type: SearchType;
  savedAt: string;
  resultCount: number;
}

export interface PlayedTrackEntry {
  track: TrackItem;
  playedAt: string;
}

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

export interface LyricsResponse {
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

export interface AiLyricsSyncResponse {
  matchesAudio: boolean;
  confidence: number;
  recommendedOffsetMs: number;
  issue: 'none' | 'wrong_song' | 'wrong_version' | 'offset_drift' | 'missing_preview';
  explanation: string;
  usedAudio: boolean;
  bestCandidateId: number | null;
  matchedLineIndex: number | null;
  matchedAtSec: number | null;
  updatedLyrics: LyricsResponse | null;
}

export interface QueueRecommendationsResponse {
  tracks: TrackItem[];
  topArtists: string[];
  relatedArtists: string[];
  mode: 'personalized' | 'discovery';
}

export interface TrackBehaviorStat {
  track: TrackItem;
  playCount: number;
  totalListenMs: number;
  skipCount: number;
  repeatCount: number;
  lastPlayedAt: string;
  lastSkippedAt?: string | null;
}

export type SwipeVerdict = 'love' | 'hate';

export interface SwipeEntry {
  track: TrackItem;
  verdict: SwipeVerdict;
  swipedAt: string;
}
