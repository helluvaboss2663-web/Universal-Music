import {
  Disc3,
  Flame,
  Home,
  Library,
  Maximize2,
  Minimize2,
  Menu,
  Palette,
  Settings,
  Video,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import Hls from 'hls.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AccountsStatusResponse,
  AppearanceSettings,
  AudioSettings,
  Language,
  MusicPlatformId,
  NavPage,
  PlayedTrackEntry,
  Playlist,
  QueueRecommendationsResponse,
  RecentWallpaperEntry,
  RepeatMode,
  SavedSearchEntry,
  SearchResponse,
  SearchType,
  SwipeEntry,
  SwipeVerdict,
  TrackBehaviorStat,
  TrackItem,
} from './types';
import {
  consumeGoogleRedirectResult,
  loadUserCloudData,
  registerWithEmail,
  reloadCurrentUser,
  saveAdminModePreference,
  sendPasswordReset,
  sendVerificationEmailToCurrentUser,
  signInWithEmail,
  signInWithGoogle,
  signOutAccount,
  subscribeAuthState,
  syncAndCheckAdminProfile,
  syncBehaviorUpsert,
  syncFavoriteDelete,
  syncFavoriteUpsert,
  syncPlaylistDelete,
  syncPlaylistTrackDelete,
  syncPlaylistTrackUpsert,
  syncPlaylistUpsert,
  syncRecentUpsert,
  syncSwipeDelete,
  syncSwipeUpsert,
} from './lib/firebase';
import { buildClientDedupKey, buildTasteProfile } from './lib/tasteEngine';
import { BOOST_OFF_GAIN, FLAT_EQ_BANDS, UmAudioEngine, normalizeEqBands } from './lib/audioEngine';
import { SpotifySdkController, extractSpotifyTrackUri } from './lib/spotifySdk';
import { YouTubePlayerController, extractYouTubeVideoId } from './lib/youtubePlayer';
import { getCopy } from './lib/i18n';
import { isTauriDesktop } from './lib/tauriBridge';
import {
  ALL_PLATFORM_IDS,
  DEFAULT_APPEARANCE,
  DEFAULT_ENABLED_PLATFORMS,
  PRESET_WALLPAPERS,
} from './lib/presets';
import {
  deleteCustomWallpaperBlob,
  deleteWallpaperHistoryBlob,
  loadCustomWallpaperBlob,
  loadWallpaperHistoryBlob,
  loadWallpaperHistoryThumb,
  saveCustomWallpaperBlob,
  saveWallpaperHistoryBlob,
} from './lib/wallpaperDb';
import { AppearanceView } from './components/AppearanceView';
import { HateOrLoveView } from './components/HateOrLoveView';
import { HomeView } from './components/HomeView';
import { LibraryView, type LibraryTab } from './components/LibraryView';
import { LyricsDrawer } from './components/LyricsDrawer';
import { OnboardingModal } from './components/OnboardingModal';
import { PlayerBar } from './components/PlayerBar';
import { PWAInstallBanner } from './components/PWAInstallButton';
import { QueueDrawer, type QueuedEntry } from './components/QueueDrawer';
import { SearchView } from './components/SearchView';
import { SettingsView, type SettingsTab } from './components/SettingsView';
import { TopbarSearch } from './components/TopbarSearch';
import { usePWAInstall } from './hooks/usePWAInstall';

const STORAGE_KEYS = {
  appearance: 'um_appearance_v1',
  audio: 'um_audio_v1',
  lang: 'um_lang_v1',
  favorites: 'um_favorites_v1',
  playlists: 'um_playlists_v1',
  history: 'um_history_v1',
  recentlyPlayed: 'um_recently_played_v1',
  savedSearches: 'um_saved_searches_v1',
  behaviorStats: 'um_behavior_stats_v1',
  swipes: 'um_swipes_v1',
  enabledPlatforms: 'um_enabled_platforms_v1',
  onboardingDone: 'um_onboarding_done_v1',
  recentWallpapers: 'um_recent_wallpapers_v1',
};

function getScopedStorageKey(baseKey: string, uid: string | null | undefined): string {
  return uid ? `${baseKey}__uid_${uid}` : baseKey;
}

function getEffectiveVolume(audio: AudioSettings, webAudioActive = false): number {
  if (audio.muted) return 0;
  // When Web Audio API engine is attached, Boost+ is handled cleanly by GainNode + safety limiter (no bass boost).
  // Otherwise scale linear player volume cleanly.
  const gain = webAudioActive ? 1 : audio.boostPlus ? 1 : BOOST_OFF_GAIN;
  return Math.max(0, Math.min(1, audio.volume * gain));
}

const DEFAULT_AUDIO: AudioSettings = {
  volume: 0.72,
  muted: false,
  autoPlayNext: true,
  country: 'DE',
  boostPlus: false,
  audioQuality: 'high',
  eqEnabled: false,
  eqPreset: 'flat',
  eqBands: [...FLAT_EQ_BANDS],
  showYoutubeVideo: false,
  shuffle: false,
  repeatMode: 'off',
  autoQueueRecommendations: true,
};

function readStorageObject<T extends object>(key: string): Partial<T> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Partial<T>;
    }
    return {};
  } catch {
    return {};
  }
}

function readStorageArray<T>(key: string, guard?: (item: unknown) => item is T): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return guard ? parsed.filter(guard) : (parsed as T[]);
  } catch {
    return [];
  }
}

function isValidTrack(item: unknown): item is TrackItem {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<TrackItem>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.platform === 'string' &&
    typeof candidate.title === 'string' &&
    typeof candidate.artist === 'string'
  );
}

function isValidPlayedEntry(item: unknown): item is PlayedTrackEntry {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<PlayedTrackEntry>;
  return typeof candidate.playedAt === 'string' && isValidTrack(candidate.track);
}

function isValidPlaylist(item: unknown): item is Playlist {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<Playlist>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    Array.isArray(candidate.tracks)
  );
}

function isValidSavedSearch(item: unknown): item is SavedSearchEntry {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<SavedSearchEntry>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.query === 'string' &&
    typeof candidate.type === 'string'
  );
}

function isValidRecentWallpaper(item: unknown): item is RecentWallpaperEntry {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Partial<RecentWallpaperEntry>;
  return (
    typeof candidate.id === 'string' &&
    (candidate.source === 'preset' || candidate.source === 'custom') &&
    typeof candidate.label === 'string' &&
    typeof candidate.usedAt === 'string'
  );
}

export default function App() {
  const [page, setPage] = useState<NavPage>('home');
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('playlists');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.lang);
      return saved === 'en' ? 'en' : 'de';
    } catch {
      return 'de';
    }
  });

  const [appearance, setAppearance] = useState<AppearanceSettings>(() => ({
    ...DEFAULT_APPEARANCE,
    ...readStorageObject<AppearanceSettings>(STORAGE_KEYS.appearance),
  }));

  const [audio, setAudio] = useState<AudioSettings>(() => ({
    ...DEFAULT_AUDIO,
    ...readStorageObject<AudioSettings>(STORAGE_KEYS.audio),
  }));

  const [favorites, setFavorites] = useState<TrackItem[]>(() =>
    readStorageArray<TrackItem>(STORAGE_KEYS.favorites, isValidTrack),
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    readStorageArray<Playlist>(STORAGE_KEYS.playlists, isValidPlaylist).map((pl) => ({
      ...pl,
      tracks: pl.tracks.filter(isValidTrack),
    })),
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    readStorageArray<string>(
      STORAGE_KEYS.history,
      (s): s is string => typeof s === 'string' && s.trim().length > 0,
    ),
  );
  const [recentlyPlayed, setRecentlyPlayed] = useState<PlayedTrackEntry[]>(() =>
    readStorageArray<PlayedTrackEntry>(STORAGE_KEYS.recentlyPlayed, isValidPlayedEntry),
  );
  const [savedSearches, setSavedSearches] = useState<SavedSearchEntry[]>(() =>
    readStorageArray<SavedSearchEntry>(STORAGE_KEYS.savedSearches, isValidSavedSearch),
  );
  const [behaviorStats, setBehaviorStats] = useState<Record<string, TrackBehaviorStat>>(() =>
    readStorageObject<Record<string, TrackBehaviorStat>>(STORAGE_KEYS.behaviorStats) as Record<
      string,
      TrackBehaviorStat
    >,
  );
  const [swipes, setSwipes] = useState<Record<string, SwipeEntry>>(() =>
    readStorageObject<Record<string, SwipeEntry>>(STORAGE_KEYS.swipes) as Record<
      string,
      SwipeEntry
    >,
  );
  const [enabledPlatforms, setEnabledPlatforms] = useState<Record<MusicPlatformId, boolean>>(
    () => ({
      ...DEFAULT_ENABLED_PLATFORMS,
      ...readStorageObject<Record<MusicPlatformId, boolean>>(STORAGE_KEYS.enabledPlatforms),
    }),
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    try {
      return !localStorage.getItem(STORAGE_KEYS.onboardingDone);
    } catch {
      return false;
    }
  });

  const activePlatformIds = useMemo(
    () => ALL_PLATFORM_IDS.filter((id) => id !== 'deezer' && enabledPlatforms[id]),
    [enabledPlatforms],
  );
  const activePlatformKey = activePlatformIds.join(',');

  const toggleEnabledPlatform = useCallback((pid: MusicPlatformId) => {
    if (pid === 'deezer' || pid === 'tidal') return;
    setEnabledPlatforms((prev) => ({
      ...prev,
      [pid]: !prev[pid],
    }));
  }, []);

  const finishOnboarding = useCallback((goToAccounts = false) => {
    try {
      localStorage.setItem(STORAGE_KEYS.onboardingDone, '1');
    } catch {
      // Ignore storage errors
    }
    setShowOnboarding(false);
    if (goToAccounts) {
      setSettingsTab('platforms');
      setPage('settings');
    }
  }, []);

  // Custom wallpaper object URL (loaded from IndexedDB on boot)
  const [customWallpaperUrl, setCustomWallpaperUrl] = useState<string | null>(null);
  const customUrlRef = useRef<string | null>(null);
  const appearanceRef = useRef<AppearanceSettings>(appearance);
  appearanceRef.current = appearance;

  // Last 5 used wallpapers (presets + custom IndexedDB blobs)
  const [recentWallpapers, setRecentWallpapers] = useState<RecentWallpaperEntry[]>(() => {
    const saved = readStorageArray<RecentWallpaperEntry>(
      STORAGE_KEYS.recentWallpapers,
      isValidRecentWallpaper,
    ).slice(0, 5);
    if (saved.length > 0) return saved;
    if (appearance.wallpaperSource === 'preset' && appearance.wallpaperPresetId) {
      const preset = PRESET_WALLPAPERS.find((w) => w.id === appearance.wallpaperPresetId);
      if (preset) {
        return [
          {
            id: `preset:${preset.id}`,
            source: 'preset',
            presetId: preset.id,
            label: lang === 'de' ? preset.nameDe : preset.nameEn,
            usedAt: new Date().toISOString(),
          },
        ];
      }
    }
    return [];
  });
  const [historyCustomUrls, setHistoryCustomUrls] = useState<Record<string, string>>({});
  const historyUrlsRef = useRef<Record<string, string>>({});
  const recentWallpapersRef = useRef<RecentWallpaperEntry[]>(recentWallpapers);
  recentWallpapersRef.current = recentWallpapers;

  // Live discovery state
  const [popular, setPopular] = useState<TrackItem[]>([]);
  const [newReleases, setNewReleases] = useState<TrackItem[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(true);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [topbarInput, setTopbarInput] = useState('');
  const [searchType, setSearchType] = useState<SearchType>('song');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(null);

  // Connected accounts state
  const [accountsStatus, setAccountsStatus] = useState<AccountsStatusResponse | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(false);

  // Firebase Account & Admin state
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminModeEnabled, setAdminModeEnabled] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const activeScopeUidRef = useRef<string | null>(null);
  const authUserRef = useRef<User | null>(null);
  const playStartedAtRef = useRef<number>(0);
  const langRef = useRef<Language>(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  // Player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const sdkRef = useRef<SpotifySdkController | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytRef = useRef<YouTubePlayerController | null>(null);
  const sdkClockRef = useRef<{ positionMs: number; updatedAt: number; playing: boolean }>({
    positionMs: 0,
    updatedAt: performance.now(),
    playing: false,
  });
  const ytClockRef = useRef<{ positionMs: number; updatedAt: number; playing: boolean }>({
    positionMs: 0,
    updatedAt: performance.now(),
    playing: false,
  });
  const playRequestIdRef = useRef(0);
  const [queue, setQueue] = useState<TrackItem[]>([]);
  const [currentTrack, setCurrentTrack] = useState<TrackItem | null>(null);
  const currentTrackRef = useRef<TrackItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [playbackMode, setPlaybackMode] = useState<
    'spotify-sdk' | 'soundcloud' | 'youtube' | 'preview' | null
  >(null);
  const playbackModeRef = useRef<
    'spotify-sdk' | 'soundcloud' | 'youtube' | 'preview' | null
  >(null);
  const [spotifySdkReady, setSpotifySdkReady] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [autoSuggestedIds, setAutoSuggestedIds] = useState<string[]>([]);
  const [queueMixing, setQueueMixing] = useState(false);
  const [tasteArtists, setTasteArtists] = useState<string[]>([]);
  const queueMixInFlightRef = useRef(false);
  const suppressedAutoFillTrackRef = useRef<string | null>(null);
  const recentMixKeysRef = useRef<string[]>([]);
  const lastAutoFillSignatureRef = useRef<string>('');
  const [ytVideoExpanded, setYtVideoExpanded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const destroyHls = useCallback(() => {
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      destroyHls();
      ytRef.current?.destroy();
      ytRef.current = null;
    };
  }, [destroyHls]);

  useEffect(() => {
    playbackModeRef.current = playbackMode;
  }, [playbackMode]);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  const getPreciseTimeMs = useCallback(() => {
    if (
      (playbackModeRef.current === 'preview' || playbackModeRef.current === 'soundcloud') &&
      audioRef.current
    ) {
      return (audioRef.current.currentTime || 0) * 1000;
    }
    if (playbackModeRef.current === 'spotify-sdk') {
      const clock = sdkClockRef.current;
      if (clock.playing) {
        return clock.positionMs + Math.max(0, performance.now() - clock.updatedAt);
      }
      return clock.positionMs;
    }
    if (playbackModeRef.current === 'youtube') {
      if (ytRef.current) {
        const info = ytRef.current.getTimeInfo();
        if (info.currentTimeSec > 0) return info.currentTimeSec * 1000;
      }
      const clock = ytClockRef.current;
      if (clock.playing) {
        return clock.positionMs + Math.max(0, performance.now() - clock.updatedAt);
      }
      return clock.positionMs;
    }
    return 0;
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const t = getCopy(lang);
  const pwa = usePWAInstall();

  // Sync CSS custom properties & .dark class on root for live preview
  useEffect(() => {
    const root = document.documentElement;
    if (appearance.themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--um-accent', appearance.accentColor);
    root.style.setProperty('--um-radius', `${appearance.borderRadius}px`);
    root.style.setProperty(
      '--um-radius-sm',
      `${Math.max(4, Math.round(appearance.borderRadius * 0.72))}px`,
    );
    root.style.setProperty('--um-panel-opacity', String(appearance.panelOpacity));
    root.style.setProperty(
      '--um-panel-blur',
      appearance.glassEnabled ? '18px' : '0px',
    );
  }, [appearance]);

  // Persist local settings & library
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.appearance, JSON.stringify(appearance));
    } catch {
      // Ignore quota errors
    }
  }, [appearance]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.audio, JSON.stringify(audio));
    } catch {
      // Ignore quota errors
    }
  }, [audio]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.lang, lang);
    } catch {
      // Ignore quota errors
    }
  }, [lang]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.favorites, uid);
      localStorage.setItem(key, JSON.stringify(favorites));
    } catch {
      // Ignore quota errors
    }
  }, [favorites, authUser?.uid]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.playlists, uid);
      localStorage.setItem(key, JSON.stringify(playlists));
    } catch {
      // Ignore quota errors
    }
  }, [playlists, authUser?.uid]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.history, uid);
      localStorage.setItem(key, JSON.stringify(recentSearches));
    } catch {
      // Ignore quota errors
    }
  }, [recentSearches, authUser?.uid]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.recentlyPlayed, uid);
      localStorage.setItem(key, JSON.stringify(recentlyPlayed));
    } catch {
      // Ignore quota errors
    }
  }, [recentlyPlayed, authUser?.uid]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.savedSearches, uid);
      localStorage.setItem(key, JSON.stringify(savedSearches));
    } catch {
      // Ignore quota errors
    }
  }, [savedSearches, authUser?.uid]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.behaviorStats, uid);
      localStorage.setItem(key, JSON.stringify(behaviorStats));
    } catch {
      // Ignore quota errors
    }
  }, [behaviorStats, authUser?.uid]);

  useEffect(() => {
    const uid = authUser?.uid ?? null;
    if (activeScopeUidRef.current !== uid) return;
    try {
      const key = getScopedStorageKey(STORAGE_KEYS.swipes, uid);
      localStorage.setItem(key, JSON.stringify(swipes));
    } catch {
      // Ignore quota errors
    }
  }, [swipes, authUser?.uid]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.enabledPlatforms,
        JSON.stringify(enabledPlatforms),
      );
    } catch {
      // Ignore quota errors
    }
  }, [enabledPlatforms]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.recentWallpapers,
        JSON.stringify(recentWallpapers.slice(0, 5)),
      );
    } catch {
      // Ignore quota errors
    }
  }, [recentWallpapers]);

  // Load persisted custom wallpaper blob & history custom wallpaper blobs from IndexedDB
  useEffect(() => {
    let active = true;
    loadCustomWallpaperBlob()
      .then((blob) => {
        if (!active || !blob) return;
        const url = URL.createObjectURL(blob);
        customUrlRef.current = url;
        setCustomWallpaperUrl(url);
        // Seed recentWallpapers if the user already had a custom wallpaper before history tracking existed
        if (
          appearanceRef.current.wallpaperSource === 'custom' &&
          recentWallpapersRef.current.length === 0
        ) {
          const seedId = 'cw-initial';
          void saveWallpaperHistoryBlob(seedId, blob).catch(() => {});
          setRecentWallpapers([
            {
              id: `custom:${seedId}`,
              source: 'custom',
              customBlobId: seedId,
              label: appearanceRef.current.wallpaperCustomName || 'Eigenes Bild',
              usedAt: new Date().toISOString(),
            },
          ]);
        }
      })
      .catch(() => {
        // IndexedDB unavailable or empty
      });

    return () => {
      active = false;
      if (customUrlRef.current) {
        URL.revokeObjectURL(customUrlRef.current);
      }
      for (const url of Object.values(historyUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      historyUrlsRef.current = {};
    };
  }, []);

  // Load compact JPEG thumbnails for recent custom wallpapers ONLY while Appearance view is open,
  // and immediately revoke object URLs when leaving so full-res bitmaps never sit idle in RAM.
  useEffect(() => {
    if (page !== 'appearance') {
      const existingUrls = Object.values(historyUrlsRef.current);
      if (existingUrls.length > 0) {
        for (const url of existingUrls) {
          URL.revokeObjectURL(url);
        }
        historyUrlsRef.current = {};
        setHistoryCustomUrls({});
      }
      return;
    }

    let active = true;
    for (const entry of recentWallpapers) {
      if (entry.source !== 'custom' || !entry.customBlobId) continue;
      const blobId = entry.customBlobId;
      if (historyUrlsRef.current[blobId]) continue;
      loadWallpaperHistoryThumb(blobId)
        .then((blob) => {
          if (!active || !blob || historyUrlsRef.current[blobId]) return;
          const url = URL.createObjectURL(blob);
          historyUrlsRef.current[blobId] = url;
          setHistoryCustomUrls((prev) => ({ ...prev, [blobId]: url }));
        })
        .catch(() => {
          // Ignore missing history blob
        });
    }
    return () => {
      active = false;
    };
  }, [page, recentWallpapers]);

  // Subscribe to Firebase Auth & check admin rights
  useEffect(() => {
    let active = true;
    const loadLocalScope = (uid: string | null) => {
      activeScopeUidRef.current = uid;
      setFavorites(readStorageArray<TrackItem>(getScopedStorageKey(STORAGE_KEYS.favorites, uid), isValidTrack));
      setPlaylists(
        readStorageArray<Playlist>(getScopedStorageKey(STORAGE_KEYS.playlists, uid), isValidPlaylist).map(
          (pl) => ({ ...pl, tracks: pl.tracks.filter(isValidTrack) }),
        ),
      );
      setRecentSearches(
        readStorageArray<string>(
          getScopedStorageKey(STORAGE_KEYS.history, uid),
          (s): s is string => typeof s === 'string' && s.trim().length > 0,
        ),
      );
      setRecentlyPlayed(
        readStorageArray<PlayedTrackEntry>(
          getScopedStorageKey(STORAGE_KEYS.recentlyPlayed, uid),
          isValidPlayedEntry,
        ),
      );
      setSavedSearches(
        readStorageArray<SavedSearchEntry>(
          getScopedStorageKey(STORAGE_KEYS.savedSearches, uid),
          isValidSavedSearch,
        ),
      );
      setBehaviorStats(
        readStorageObject<Record<string, TrackBehaviorStat>>(
          getScopedStorageKey(STORAGE_KEYS.behaviorStats, uid),
        ) as Record<string, TrackBehaviorStat>,
      );
      setSwipes(
        readStorageObject<Record<string, SwipeEntry>>(
          getScopedStorageKey(STORAGE_KEYS.swipes, uid),
        ) as Record<string, SwipeEntry>,
      );
    };

    const unsubscribe = subscribeAuthState((user) => {
      if (!active) return;
      const nextUid = user?.uid ?? null;
      if (activeScopeUidRef.current !== nextUid) {
        loadLocalScope(nextUid);
      }
      setAuthUser(user);
      setAuthError(null);
      if (!user) {
        setIsAdmin(false);
        setAdminModeEnabled(false);
        setCloudSyncing(false);
        setAuthReady(true);
        return;
      }

      void (async () => {
        try {
          const profile = await syncAndCheckAdminProfile(user);
          let verifiedServerAdmin = profile.isAdmin;
          try {
            const idToken = await user.getIdToken();
            const meResp = await fetch('/api/admin/me', {
              headers: { Authorization: `Bearer ${idToken}` },
            });
            if (meResp.ok) {
              const me = (await meResp.json()) as { isAdmin?: boolean };
              if (typeof me.isAdmin === 'boolean') {
                verifiedServerAdmin = verifiedServerAdmin || me.isAdmin;
              }
            }
          } catch {
            // Fall back cleanly to Firestore role check
          }
          if (!active) return;
          setIsAdmin(verifiedServerAdmin);
          setAdminModeEnabled(verifiedServerAdmin && profile.adminModeEnabled);

          if (user.emailVerified) {
            setCloudSyncing(true);
            try {
              const cloud = await loadUserCloudData(user.uid);
              if (active && cloud && activeScopeUidRef.current === user.uid) {
                setFavorites((prev) => {
                  const map = new Map<string, TrackItem>();
                  for (const tr of [...cloud.favorites, ...prev]) map.set(tr.id, tr);
                  return Array.from(map.values()).slice(0, 100);
                });
                setRecentlyPlayed((prev) => {
                  const map = new Map<string, PlayedTrackEntry>();
                  for (const e of [...cloud.recentlyPlayed, ...prev]) {
                    const existing = map.get(e.track.id);
                    if (!existing || e.playedAt > existing.playedAt) map.set(e.track.id, e);
                  }
                  return Array.from(map.values())
                    .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
                    .slice(0, 50);
                });
                setPlaylists((prev) => {
                  const map = new Map<string, Playlist>();
                  for (const pl of [...prev, ...cloud.playlists]) {
                    const existing = map.get(pl.id);
                    if (!existing) {
                      map.set(pl.id, pl);
                    } else {
                      const trackMap = new Map<string, TrackItem>();
                      for (const tr of [...existing.tracks, ...pl.tracks]) trackMap.set(tr.id, tr);
                      map.set(pl.id, { ...pl, tracks: Array.from(trackMap.values()) });
                    }
                  }
                  return Array.from(map.values());
                });
                setBehaviorStats((prev) => {
                  const next = { ...prev };
                  for (const [k, cStat] of Object.entries(cloud.behaviorStats)) {
                    const lStat = next[k];
                    if (!lStat) {
                      next[k] = cStat;
                    } else {
                      next[k] = {
                        ...lStat,
                        playCount: Math.max(lStat.playCount, cStat.playCount),
                        totalListenMs: Math.max(lStat.totalListenMs, cStat.totalListenMs),
                        skipCount: Math.max(lStat.skipCount, cStat.skipCount),
                        repeatCount: Math.max(lStat.repeatCount, cStat.repeatCount),
                        lastPlayedAt:
                          cStat.lastPlayedAt > lStat.lastPlayedAt
                            ? cStat.lastPlayedAt
                            : lStat.lastPlayedAt,
                      };
                    }
                  }
                  return next;
                });
                setSwipes((prev) => ({ ...prev, ...cloud.swipes }));
              }
            } catch {
              // Keep local UID cache if Firestore sync temporarily fails
            } finally {
              if (active) setCloudSyncing(false);
            }
          }
        } catch (err) {
          if (!active) return;
          setIsAdmin(false);
          setAdminModeEnabled(false);
          setAuthError(
            langRef.current === 'de'
              ? 'Konto-Profil konnte nicht geladen werden.'
              : 'Failed to load account profile.',
          );
          console.error(err);
        } finally {
          if (active) setAuthReady(true);
        }
      })();
    });

    void consumeGoogleRedirectResult()
      .then((redirectUser) => {
        if (!active || !redirectUser) return;
        setAuthUser(redirectUser);
        setAuthError(null);
        setSettingsTab('general');
        setPage('settings');
      })
      .catch((err) => {
        if (!active) return;
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        const msg = err instanceof Error ? err.message : '';
        const combined = `${code} ${msg}`;
        if (combined.includes('unauthorized-domain')) {
          const host = window.location.hostname || 'tauri.localhost';
          setAuthError(
            langRef.current === 'de'
              ? `Diese Desktop-Adresse („${host}“) ist in Firebase Auth noch nicht freigegeben. Füge „${host}“ unter Authentication → Settings → Authorized domains hinzu.`
              : `This desktop origin (“${host}”) is not authorized in Firebase Auth yet.`,
          );
        } else if (code || msg) {
          setAuthError(
            langRef.current === 'de'
              ? `Google-Anmeldung fehlgeschlagen (${code || msg}).`
              : `Google sign-in failed (${code || msg}).`,
          );
        }
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const clientId =
        typeof err === 'object' && err !== null && 'clientId' in err
          ? String((err as { clientId?: unknown }).clientId || '')
          : '';
      const msg = err instanceof Error ? err.message : '';
      const combined = `${code} ${msg}`;
      if (
        combined.includes('popup-closed-by-user') ||
        combined.includes('cancelled-popup-request')
      ) {
        return;
      }
      if (combined.includes('google-audience-mismatch')) {
        const idHint = clientId ? ` („${clientId}“)` : '';
        setAuthError(
          lang === 'de'
            ? `Google-Konto bestätigt, aber Firebase Auth muss die OAuth Client-ID${idHint} noch freigeben: Firebase Console → Authentication → Sign-in method → Google → Web SDK configuration → Safelist client IDs.`
            : `Google account verified, but Firebase Auth needs the OAuth Client ID${idHint} safelisted under Authentication → Sign-in method → Google → Web SDK configuration → Safelist client IDs.`,
        );
        return;
      }
      if (combined.includes('google-signin-unconfigured')) {
        setAuthError(
          lang === 'de'
            ? 'Die Desktop-Google-Anmeldung ist auf dem Live-Server noch nicht veröffentlicht. Bitte veröffentliche die Web-App einmal und versuche es erneut.'
            : 'Desktop Google sign-in is not live on the server yet. Please publish the web app and try again.',
        );
        return;
      }
      if (combined.includes('google-signin-timeout')) {
        setAuthError(
          lang === 'de'
            ? 'Die Google-Anmeldung im Browser hat zu lange gedauert oder wurde abgebrochen. Bitte versuche es erneut.'
            : 'Google sign-in in the browser timed out or was cancelled. Please try again.',
        );
        return;
      }
      if (combined.includes('tauri-open-url-failed')) {
        setAuthError(
          lang === 'de'
            ? 'Standard-Browser konnte nicht geöffnet werden. Bitte aktualisiere die Desktop-App auf v1.0.7 und versuche es erneut.'
            : 'Could not open the system browser. Please update the desktop app to v1.0.7 and try again.',
        );
        return;
      }
      if (combined.includes('google-signin-server-error')) {
        setAuthError(
          lang === 'de'
            ? `Google-Anmeldung fehlgeschlagen: ${msg}`
            : `Google sign-in failed: ${msg}`,
        );
        return;
      }
      if (combined.includes('unauthorized-domain')) {
        const host = window.location.hostname || 'tauri.localhost';
        setAuthError(
          lang === 'de'
            ? `Diese Desktop-Adresse („${host}“) ist in Firebase Auth noch nicht freigegeben. Füge „${host}“ in der Firebase Console unter Authentication → Settings → Authorized domains hinzu oder melde dich in der Web-App im Browser an.`
            : `This desktop origin (“${host}”) is not authorized in Firebase Auth yet. Add “${host}” under Authentication → Settings → Authorized domains in the Firebase Console, or sign in via the web app in your browser.`,
        );
        return;
      }
      if (combined.includes('popup-blocked')) {
        setAuthError(
          isTauriDesktop()
            ? lang === 'de'
              ? 'Google-Popups werden in dieser Desktop-App blockiert. Bitte installiere die aktuelle Desktop-App v1.0.7, damit die Anmeldung automatisch im Standard-Browser läuft.'
              : 'Google popups are blocked in this desktop app. Please update to v1.0.7 to sign in via your system browser.'
            : lang === 'de'
              ? 'Anmelde-Popup wurde blockiert. Bitte Popups erlauben und erneut versuchen.'
              : 'Sign-in popup was blocked. Please allow popups and try again.',
        );
        return;
      }
      if (
        combined.includes('operation-not-supported-in-this-environment') ||
        combined.includes('web-storage-unsupported')
      ) {
        setAuthError(
          lang === 'de'
            ? 'Google-Popup wird in dieser Desktop-Umgebung nicht unterstützt. Bitte aktualisiere auf v1.0.7 oder nutze die Anmeldung im Browser.'
            : 'Google popup sign-in is not supported in this desktop environment. Please update to v1.0.7 or sign in via the browser.',
        );
        return;
      }
      if (combined.includes('network-request-failed')) {
        setAuthError(
          lang === 'de'
            ? 'Netzwerkfehler bei der Google-Anmeldung. Bitte Internetverbindung prüfen.'
            : 'Network error during Google sign-in. Please check your internet connection.',
        );
        return;
      }
      const detail = code || msg;
      setAuthError(
        lang === 'de'
          ? `Google-Anmeldung fehlgeschlagen${detail ? ` (${detail})` : ''}.`
          : `Google sign-in failed${detail ? ` (${detail})` : ''}.`,
      );
    } finally {
      setAuthBusy(false);
    }
  }, [lang]);

  const formatEmailAuthError = useCallback(
    (err: unknown): string => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code.includes('operation-not-allowed')) {
        return lang === 'de'
          ? 'E-Mail/Passwort-Anmeldung ist in Firebase Auth noch deaktiviert. Bitte aktiviere sie in der Firebase Console unter Authentication → Sign-in method → Email/Password.'
          : 'Email/Password sign-in is disabled in Firebase Auth. Enable it under Authentication → Sign-in method → Email/Password.';
      }
      if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
        return lang === 'de'
          ? 'E-Mail oder Passwort ist nicht korrekt.'
          : 'Incorrect email or password.';
      }
      if (code.includes('email-already-in-use')) {
        return lang === 'de'
          ? 'Für diese E-Mail-Adresse existiert bereits ein Konto. Bitte melde dich an.'
          : 'An account already exists with this email. Please sign in.';
      }
      if (code.includes('weak-password')) {
        return lang === 'de'
          ? 'Das Passwort muss mindestens 6 Zeichen lang sein.'
          : 'Password must be at least 6 characters long.';
      }
      if (code.includes('invalid-email')) {
        return lang === 'de' ? 'Bitte gib eine gültige E-Mail-Adresse ein.' : 'Please enter a valid email address.';
      }
      if (code.includes('too-many-requests')) {
        return lang === 'de'
          ? 'Zu viele Versuche. Bitte warte kurz und versuche es erneut.'
          : 'Too many attempts. Please wait a moment and try again.';
      }
      return lang === 'de'
        ? `Anmeldung fehlgeschlagen${code ? ` (${code})` : ''}.`
        : `Sign-in failed${code ? ` (${code})` : ''}.`;
    },
    [lang],
  );

  const handleEmailSignIn = useCallback(
    async (email: string, password: string) => {
      setAuthBusy(true);
      setAuthError(null);
      setAuthNotice(null);
      try {
        await signInWithEmail(email, password);
      } catch (err) {
        setAuthError(formatEmailAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    [formatEmailAuthError],
  );

  const handleEmailRegister = useCallback(
    async (email: string, password: string, displayName: string) => {
      setAuthBusy(true);
      setAuthError(null);
      setAuthNotice(null);
      try {
        const result = await registerWithEmail(email, password, displayName, lang);
        if (result.verificationSent) {
          setAuthNotice(
            lang === 'de'
              ? `Konto erstellt! Bestätigungslink wurde an ${email.trim()} gesendet (Absender: noreply@polar-cider-43x0l.firebaseapp.com). Bitte prüfe auch deinen Spam-/Junk-Ordner.`
              : `Account created! Verification link sent to ${email.trim()} (sender: noreply@polar-cider-43x0l.firebaseapp.com). Please also check your spam/junk folder.`,
          );
        } else {
          setAuthError(
            lang === 'de'
              ? `Konto erstellt, aber die Bestätigungs-E-Mail konnte nicht gesendet werden (${result.verificationError || 'unbekannt'}). Bitte klicke unten auf „Link senden“.`
              : `Account created, but the verification email could not be sent (${result.verificationError || 'unknown'}). Please click “Resend link” below.`,
          );
        }
      } catch (err) {
        setAuthError(formatEmailAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    [formatEmailAuthError, lang],
  );

  const handlePasswordReset = useCallback(
    async (email: string) => {
      setAuthBusy(true);
      setAuthError(null);
      setAuthNotice(null);
      try {
        await sendPasswordReset(email);
        setAuthNotice(
          lang === 'de'
            ? 'Falls ein Konto existiert, wurde ein Link zum Zurücksetzen gesendet.'
            : 'If an account exists, a password reset link has been sent.',
        );
      } catch (err) {
        setAuthError(formatEmailAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    [formatEmailAuthError, lang],
  );

  const handleResendVerification = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendVerificationEmailToCurrentUser(lang);
      const targetEmail = authUserRef.current?.email || '';
      setAuthNotice(
        lang === 'de'
          ? `Bestätigungslink erneut${targetEmail ? ` an ${targetEmail}` : ''} gesendet (Absender: noreply@polar-cider-43x0l.firebaseapp.com). Bitte prüfe auch deinen Spam-/Junk-Ordner.`
          : `Verification email resent${targetEmail ? ` to ${targetEmail}` : ''} (sender: noreply@polar-cider-43x0l.firebaseapp.com). Please also check your spam/junk folder.`,
      );
    } catch (err) {
      setAuthError(formatEmailAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }, [formatEmailAuthError, lang]);

  const handleRefreshVerification = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const updated = await reloadCurrentUser();
      if (updated?.emailVerified) {
        setAuthUser(updated);
        setAuthNotice(
          lang === 'de'
            ? 'E-Mail bestätigt! Cloud-Sync ist jetzt aktiv.'
            : 'Email verified! Cloud sync is now active.',
        );
        const cloud = await loadUserCloudData(updated.uid);
        if (cloud && activeScopeUidRef.current === updated.uid) {
          setFavorites((prev) => {
            const map = new Map<string, TrackItem>();
            for (const tr of [...cloud.favorites, ...prev]) map.set(tr.id, tr);
            return Array.from(map.values()).slice(0, 100);
          });
          setSwipes((prev) => ({ ...prev, ...cloud.swipes }));
        }
      } else {
        setAuthNotice(
          lang === 'de'
            ? 'Noch nicht bestätigt. Bitte klicke zuerst auf den Link in deiner E-Mail.'
            : 'Not verified yet. Please click the link in your email first.',
        );
      }
    } catch {
      setAuthError(
        lang === 'de'
          ? 'Status konnte nicht geprüft werden.'
          : 'Could not refresh verification status.',
      );
    } finally {
      setAuthBusy(false);
    }
  }, [lang]);

  const handleGoogleSignOut = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOutAccount();
      setIsAdmin(false);
      setAdminModeEnabled(false);
    } catch {
      setAuthError(lang === 'de' ? 'Abmeldung fehlgeschlagen.' : 'Sign-out failed.');
    } finally {
      setAuthBusy(false);
    }
  }, [lang]);

  const handleToggleAdminMode = useCallback(async () => {
    if (!authUser || !isAdmin) return;
    const next = !adminModeEnabled;
    setAdminModeEnabled(next);
    setAuthError(null);
    try {
      await saveAdminModePreference(authUser.uid, next);
    } catch {
      setAdminModeEnabled(!next);
      setAuthError(
        lang === 'de'
          ? 'Admin-Einstellung konnte nicht gespeichert werden.'
          : 'Could not save Admin setting.',
      );
    }
  }, [adminModeEnabled, authUser, isAdmin, lang]);

  // Load account connection statuses from server
  const refreshAccounts = useCallback(async () => {
    setAccountsLoading(true);
    try {
      const headers: HeadersInit = {};
      let endpoint = '/api/accounts/status';
      if (authUser && isAdmin && adminModeEnabled) {
        const idToken = await authUser.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
        endpoint = '/api/accounts/status?admin=1';
      }
      const resp = await fetch(endpoint, {
        credentials: 'include',
        headers,
      });
      if (resp.ok) {
        const data = (await resp.json()) as AccountsStatusResponse;
        setAccountsStatus(data);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setAccountsLoading(false);
    }
  }, [authUser, isAdmin, adminModeEnabled]);

  // Load real discovery feed strictly from enabled official music catalogs
  const refreshDiscover = useCallback(async () => {
    if (!activePlatformKey) {
      setPopular([]);
      setNewReleases([]);
      setDiscoverLoading(false);
      return;
    }
    setDiscoverLoading(true);
    try {
      const resp = await fetch(
        `/api/discover?country=${encodeURIComponent(audio.country)}&platforms=${encodeURIComponent(activePlatformKey)}`,
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          popular?: TrackItem[];
          newReleases?: TrackItem[];
        };
        setPopular(data.popular ?? []);
        setNewReleases(data.newReleases ?? []);
      }
    } catch {
      // Ignore transient fetch errors
    } finally {
      setDiscoverLoading(false);
    }
  }, [audio.country, activePlatformKey]);

  useEffect(() => {
    void refreshAccounts();
  }, [refreshAccounts]);

  useEffect(() => {
    void refreshDiscover();
  }, [refreshDiscover]);

  const searchRequestIdRef = useRef(0);

  // Unified cross-platform search
  const executeSearch = useCallback(
    async (rawQ?: string, rawType?: SearchType, recordHistory = true) => {
      const q = (rawQ ?? searchQuery).trim();
      const sType = rawType ?? searchType;
      if (!q) return;

      const reqId = ++searchRequestIdRef.current;

      setSearchQuery(q);
      setTopbarInput(q);
      setSearchType(sType);
      setSearchError(null);

      if (!activePlatformKey) {
        setSearchResponse(null);
        setSearchError(
          lang === 'de'
            ? 'Bitte aktiviere mindestens eine Plattform unter Einstellungen → Connected Platforms.'
            : 'Please enable at least one platform in Settings → Connected Platforms.',
        );
        return;
      }

      setSearchLoading(true);
      if (recordHistory) {
        setRecentSearches((prev) => [q, ...prev.filter((item) => item !== q)].slice(0, 12));
      }

      try {
        const url = new URL('/api/search', window.location.origin);
        url.searchParams.set('q', q);
        url.searchParams.set('type', sType);
        url.searchParams.set('country', audio.country);
        url.searchParams.set('platforms', activePlatformKey);
        const resp = await fetch(url.toString(), { credentials: 'include' });
        const data = (await resp.json()) as SearchResponse & { error?: string };
        if (reqId !== searchRequestIdRef.current) return;
        if (!resp.ok) {
          throw new Error(data.error || 'Suche fehlgeschlagen');
        }
        setSearchResponse(data);
      } catch (err) {
        if (reqId !== searchRequestIdRef.current) return;
        setSearchError(err instanceof Error ? err.message : 'Suchfehler');
      } finally {
        if (reqId === searchRequestIdRef.current) {
          setSearchLoading(false);
        }
      }
    },
    [activePlatformKey, audio.country, lang, searchQuery, searchType],
  );

  const spotifyConnected = accountsStatus?.platforms?.spotify?.status === 'connected';
  const spotifyIsFree = accountsStatus?.platforms?.spotify?.isPremium === false;
  const volumeRef = useRef(getEffectiveVolume(audio));

  useEffect(() => {
    volumeRef.current = getEffectiveVolume(audio);
  }, [audio.volume, audio.muted, audio.boostPlus]);

  // Initialize official Spotify Web Playback SDK only when Spotify is connected and not known to be Free
  useEffect(() => {
    if (!spotifyConnected || spotifyIsFree) {
      sdkRef.current?.disconnect();
      sdkRef.current = null;
      setSpotifySdkReady(false);
      return;
    }

    const controller = new SpotifySdkController((update) => {
      setSpotifySdkReady(update.ready);
      if (update.error && playbackModeRef.current === 'spotify-sdk') {
        setAudioError(update.error);
      }
      if (playbackModeRef.current !== 'spotify-sdk') return;
      setIsPlaying(update.isPlaying);
      if (update.durationMs > 0) {
        setDuration(update.durationMs / 1000);
      }
      if (update.positionMs >= 0) {
        sdkClockRef.current = {
          positionMs: update.positionMs,
          updatedAt: performance.now(),
          playing: update.isPlaying,
        };
        setCurrentTime(update.positionMs / 1000);
      } else {
        sdkClockRef.current.playing = update.isPlaying;
      }
      if (update.ended) {
        handleTrackEndedRef.current();
      }
    });
    sdkRef.current = controller;
    void controller.init(volumeRef.current).then((ok) => {
      if (sdkRef.current === controller) {
        setSpotifySdkReady(ok);
      }
    });

    return () => {
      controller.disconnect();
      if (sdkRef.current === controller) {
        sdkRef.current = null;
      }
      setSpotifySdkReady(false);
    };
  }, [spotifyConnected, spotifyIsFree]);

  // Keep Spotify SDK clock locked to actual audio output (eliminates drift & startup delay)
  useEffect(() => {
    if (playbackMode !== 'spotify-sdk' || !isPlaying) return;
    let tickCount = 0;
    const syncTimer = window.setInterval(() => {
      tickCount += 1;
      setCurrentTime(getPreciseTimeMs() / 1000);
      if (tickCount % 4 === 0 && sdkRef.current) {
        void sdkRef.current.getPosition().then((state) => {
          if (!state || playbackModeRef.current !== 'spotify-sdk') return;
          sdkClockRef.current = {
            positionMs: state.positionMs,
            updatedAt: performance.now(),
            playing: state.isPlaying,
          };
          setCurrentTime(state.positionMs / 1000);
          if (state.durationMs > 0) {
            setDuration(state.durationMs / 1000);
          }
        });
      }
    }, 250);
    return () => window.clearInterval(syncTimer);
  }, [playbackMode, isPlaying, getPreciseTimeMs]);

  // Keep YouTube clock synced with live IFrame playback
  useEffect(() => {
    if (playbackMode !== 'youtube' || !isPlaying) return;
    const syncTimer = window.setInterval(() => {
      if (!ytRef.current || playbackModeRef.current !== 'youtube') return;
      const info = ytRef.current.getTimeInfo();
      ytClockRef.current = {
        positionMs: info.currentTimeSec * 1000,
        updatedAt: performance.now(),
        playing: true,
      };
      setCurrentTime(info.currentTimeSec);
      if (info.durationSec > 0) {
        setDuration(info.durationSec);
      }
    }, 250);
    return () => window.clearInterval(syncTimer);
  }, [playbackMode, isPlaying]);

  const audioEngineRef = useRef<UmAudioEngine | null>(null);
  const lastEndedAtRef = useRef(0);
  const pendingAutoPlayRef = useRef(false);
  const pageRef = useRef(page);
  pageRef.current = page;
  const prevPageRef = useRef(page);
  const playbackOriginRef = useRef<'hate-or-love' | 'other' | null>(null);

  // Sync volume, mute, 10-band EQ & Boost+ (loudness only) to HTML5 audio, Spotify SDK, and YouTube IFrame Player
  useEffect(() => {
    const engine = audioEngineRef.current;
    const webAudioActive = Boolean(engine?.isActive);
    const htmlLevel = getEffectiveVolume(audio, webAudioActive);
    const externalLevel = getEffectiveVolume(audio, false);
    if (audioRef.current) {
      audioRef.current.volume = htmlLevel;
      audioRef.current.muted = audio.muted;
    }
    if (engine?.isActive) {
      engine.update({
        eqEnabled: Boolean(audio.eqEnabled),
        bands: normalizeEqBands(audio.eqBands),
        boostPlus: Boolean(audio.boostPlus),
      });
    }
    if (sdkRef.current && spotifySdkReady) {
      void sdkRef.current.setVolume(externalLevel);
    }
    if (ytRef.current) {
      ytRef.current.setAudio(externalLevel, audio.muted);
    }
  }, [
    audio.volume,
    audio.muted,
    audio.boostPlus,
    audio.eqEnabled,
    audio.eqBands,
    spotifySdkReady,
  ]);

  const recordPlayedTrack = useCallback((track: TrackItem) => {
    const nowIso = new Date().toISOString();
    const entry: PlayedTrackEntry = {
      track,
      playedAt: nowIso,
    };
    playStartedAtRef.current = performance.now();
    setRecentlyPlayed((prev) =>
      [entry, ...prev.filter((item) => item.track.id !== track.id)].slice(0, 50),
    );
    setBehaviorStats((prev) => {
      const existing = prev[track.id];
      const nextStat: TrackBehaviorStat = {
        track,
        playCount: (existing?.playCount ?? 0) + 1,
        totalListenMs: existing?.totalListenMs ?? 0,
        skipCount: existing?.skipCount ?? 0,
        repeatCount: existing ? existing.repeatCount + 1 : 0,
        lastPlayedAt: nowIso,
        lastSkippedAt: existing?.lastSkippedAt ?? null,
      };
      const user = authUserRef.current;
      if (user?.emailVerified) {
        void syncBehaviorUpsert(user.uid, nextStat);
      }
      return { ...prev, [track.id]: nextStat };
    });
    const user = authUserRef.current;
    if (user?.emailVerified) {
      void syncRecentUpsert(user.uid, entry);
    }
  }, []);

  const recordTrackSkip = useCallback((track: TrackItem | null | undefined, elapsedMs: number) => {
    if (!track || elapsedMs < 500 || elapsedMs >= 10_000) return;
    const nowIso = new Date().toISOString();
    setBehaviorStats((prev) => {
      const existing = prev[track.id];
      const nextStat: TrackBehaviorStat = {
        track,
        playCount: existing?.playCount ?? 1,
        totalListenMs: (existing?.totalListenMs ?? 0) + Math.round(elapsedMs),
        skipCount: (existing?.skipCount ?? 0) + 1,
        repeatCount: existing?.repeatCount ?? 0,
        lastPlayedAt: existing?.lastPlayedAt ?? nowIso,
        lastSkippedAt: nowIso,
      };
      const user = authUserRef.current;
      if (user?.emailVerified) {
        void syncBehaviorUpsert(user.uid, nextStat);
      }
      return { ...prev, [track.id]: nextStat };
    });
  }, []);

  const recordTrackRepeat = useCallback((track: TrackItem | null | undefined) => {
    if (!track) return;
    const nowIso = new Date().toISOString();
    playStartedAtRef.current = performance.now();
    setBehaviorStats((prev) => {
      const existing = prev[track.id];
      const nextStat: TrackBehaviorStat = {
        track,
        playCount: (existing?.playCount ?? 0) + 1,
        totalListenMs: existing?.totalListenMs ?? 0,
        skipCount: existing?.skipCount ?? 0,
        repeatCount: (existing?.repeatCount ?? 0) + 1,
        lastPlayedAt: nowIso,
        lastSkippedAt: existing?.lastSkippedAt ?? null,
      };
      const user = authUserRef.current;
      if (user?.emailVerified) {
        void syncBehaviorUpsert(user.uid, nextStat);
      }
      return { ...prev, [track.id]: nextStat };
    });
  }, []);

  // Play track directly inside the app (Spotify Web Playback SDK full stream or automatic official preview)
  const playTrack = useCallback(
    async (track: TrackItem, trackQueue?: TrackItem[]) => {
      if (currentTrackRef.current && currentTrackRef.current.id !== track.id) {
        const elapsedMs =
          playStartedAtRef.current > 0
            ? performance.now() - playStartedAtRef.current
            : 0;
        recordTrackSkip(currentTrackRef.current, elapsedMs);
      }
      if (trackQueue && trackQueue.length > 0) {
        setQueue(trackQueue);
        setAutoSuggestedIds([]);
        suppressedAutoFillTrackRef.current = null;
      } else if (currentTrackRef.current?.id !== track.id) {
        suppressedAutoFillTrackRef.current = null;
      }

      // Toggle Play/Pause when clicking the currently active track
      if (currentTrack?.id === track.id && playbackMode) {
        if (playbackMode === 'spotify-sdk' && sdkRef.current) {
          if (isPlaying) {
            const elapsed =
              sdkClockRef.current.positionMs +
              (sdkClockRef.current.playing
                ? performance.now() - sdkClockRef.current.updatedAt
                : 0);
            sdkClockRef.current = {
              positionMs: elapsed,
              updatedAt: performance.now(),
              playing: false,
            };
            await sdkRef.current.pause();
            setIsPlaying(false);
          } else {
            sdkClockRef.current = {
              positionMs: sdkClockRef.current.positionMs,
              updatedAt: performance.now(),
              playing: true,
            };
            await sdkRef.current.resume();
            setIsPlaying(true);
          }
          return;
        }
        if (playbackMode === 'youtube' && ytRef.current) {
          if (isPlaying) {
            ytRef.current.pause();
            ytClockRef.current.playing = false;
            setIsPlaying(false);
          } else {
            ytRef.current.play();
            ytClockRef.current.updatedAt = performance.now();
            ytClockRef.current.playing = true;
            setIsPlaying(true);
          }
          return;
        }
        if (
          (playbackMode === 'preview' || playbackMode === 'soundcloud') &&
          audioRef.current
        ) {
          if (isPlaying) {
            audioRef.current.pause();
            setIsPlaying(false);
          } else {
            void audioRef.current
              .play()
              .then(() => setIsPlaying(true))
              .catch(() => setAudioError(t.player.audioError));
          }
          return;
        }
      }

      const reqId = ++playRequestIdRef.current;
      playbackOriginRef.current =
        pageRef.current === 'hate-or-love' ? 'hate-or-love' : 'other';

      // Cleanly pause opposite engines before switching tracks
      destroyHls();
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (sdkRef.current && playbackModeRef.current === 'spotify-sdk') {
        void sdkRef.current.pause();
      }
      if (ytRef.current && playbackModeRef.current === 'youtube') {
        ytRef.current.stop();
      }

      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(0);
      setAudioError(null);
      setIsPlaying(false);
      setPlaybackMode(null);
      setLoadingAudio(true);

      const startAudioStream = async (
        url: string,
        mode: 'preview' | 'soundcloud',
        expectedDurationMs?: number | null,
      ): Promise<boolean> => {
        if (reqId !== playRequestIdRef.current || !audioRef.current) return false;
        destroyHls();
        playbackModeRef.current = mode;
        setPlaybackMode(mode);
        if (expectedDurationMs && expectedDurationMs > 0) {
          setDuration(expectedDurationMs / 1000);
        }
        const el = audioRef.current;
        const canTryCors = !audioEngineRef.current;
        if (canTryCors) {
          el.crossOrigin = 'anonymous';
        }
        el.src = url;
        el.volume = getEffectiveVolume(audio, Boolean(audioEngineRef.current?.isActive));
        el.muted = audio.muted;
        el.load();
        try {
          await el.play();
          if (reqId === playRequestIdRef.current) {
            setIsPlaying(true);
            recordPlayedTrack(track);
          }
          return true;
        } catch {
          // If the remote audio host doesn't send CORS headers, retry immediately without crossOrigin
          if (canTryCors && el.crossOrigin) {
            el.removeAttribute('crossorigin');
            el.src = url;
            el.volume = volumeRef.current;
            el.load();
            try {
              await el.play();
              if (reqId === playRequestIdRef.current) {
                setIsPlaying(true);
                recordPlayedTrack(track);
              }
              return true;
            } catch {
              // Fall through to standard error below
            }
          }
          if (reqId === playRequestIdRef.current) {
            setIsPlaying(false);
            setAudioError(t.player.audioError);
          }
          return false;
        }
      };

      const startSoundCloudHls = async (
        m3u8Url: string,
        expectedDurationMs?: number | null,
      ): Promise<boolean> => {
        const el = audioRef.current;
        if (reqId !== playRequestIdRef.current || !el) return false;
        destroyHls();

        if (!Hls.isSupported()) {
          if (el.canPlayType('application/vnd.apple.mpegurl')) {
            return startAudioStream(m3u8Url, 'soundcloud', expectedDurationMs);
          }
          return false;
        }

        playbackModeRef.current = 'soundcloud';
        setPlaybackMode('soundcloud');
        if (expectedDurationMs && expectedDurationMs > 0) {
          setDuration(expectedDurationMs / 1000);
        }
        el.volume = volumeRef.current;
        el.muted = audio.muted;

        return new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            resolve(ok);
          };

          // Cap decoded buffer window in RAM while keeping full original audio bitrate
          const hls = new Hls({
            enableWorker: true,
            maxBufferLength: 20,
            maxMaxBufferLength: 35,
            backBufferLength: 10,
            maxBufferSize: 12 * 1000 * 1000,
          });
          hlsRef.current = hls;

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (reqId !== playRequestIdRef.current) {
              hls.destroy();
              if (hlsRef.current === hls) hlsRef.current = null;
              finish(false);
              return;
            }
            void el
              .play()
              .then(() => {
                if (reqId === playRequestIdRef.current) {
                  setIsPlaying(true);
                  recordPlayedTrack(track);
                  finish(true);
                } else {
                  finish(false);
                }
              })
              .catch(() => {
                if (reqId === playRequestIdRef.current) {
                  setIsPlaying(false);
                }
                finish(false);
              });
          });

          hls.on(Hls.Events.ERROR, (_evt, errData) => {
            if (errData.fatal) {
              hls.destroy();
              if (hlsRef.current === hls) hlsRef.current = null;
              finish(false);
            }
          });

          hls.loadSource(m3u8Url);
          hls.attachMedia(el);
        });
      };

      try {
        // Path 1: Full-length stream directly from Spotify servers via Web Playback SDK
        if (track.platform === 'spotify') {
          const uri = extractSpotifyTrackUri(track.externalUrl, track.id);
          if (uri && sdkRef.current) {
            let ready = sdkRef.current.isReady;
            if (!ready && spotifyConnected) {
              ready = await sdkRef.current.init(volumeRef.current);
              if (reqId !== playRequestIdRef.current) return;
              setSpotifySdkReady(ready);
            }
            if (ready) {
              const started = await sdkRef.current.playUri(uri);
              if (reqId !== playRequestIdRef.current) return;
              if (started) {
                void sdkRef.current.setVolume(volumeRef.current);
                playbackModeRef.current = 'spotify-sdk';
                setPlaybackMode('spotify-sdk');
                sdkClockRef.current = {
                  positionMs: 0,
                  updatedAt: performance.now(),
                  playing: true,
                };
                setDuration((track.durationMs ?? 0) / 1000);
                setIsPlaying(true);
                setLoadingAudio(false);
                recordPlayedTrack(track);
                return;
              }
            }
          }
        }

        // Path 2: Native SoundCloud audio / HLS stream directly inside the app
        if (track.platform === 'soundcloud' && track.externalUrl) {
          const scResp = await fetch(
            `/api/soundcloud/stream?url=${encodeURIComponent(track.externalUrl)}`,
          );
          if (reqId !== playRequestIdRef.current) return;
          if (scResp.ok) {
            const scData = (await scResp.json()) as {
              streamUrl?: string | null;
              streamType?: 'audio' | 'hls' | null;
              durationMs?: number | null;
            };
            if (reqId !== playRequestIdRef.current) return;
            if (scData.streamUrl) {
              const started =
                scData.streamType === 'audio'
                  ? await startAudioStream(
                      scData.streamUrl,
                      'soundcloud',
                      scData.durationMs ?? track.durationMs,
                    )
                  : await startSoundCloudHls(
                      scData.streamUrl,
                      scData.durationMs ?? track.durationMs,
                    );
              if (started) return;
            }
          }
        }

        // Path 2b: In-app YouTube playback (audio + optional Music Video toggle)
        if (track.platform === 'youtube-music') {
          const videoId = extractYouTubeVideoId(track.externalUrl, track.id);
          if (videoId && ytHostRef.current) {
            if (!ytRef.current) {
              ytRef.current = new YouTubePlayerController(ytHostRef.current, {
                onState: (st) => {
                  if (playbackModeRef.current !== 'youtube') return;
                  setIsPlaying(st.isPlaying);
                  ytClockRef.current = {
                    positionMs: st.currentTimeSec * 1000,
                    updatedAt: performance.now(),
                    playing: st.isPlaying,
                  };
                  if (st.durationSec > 0) setDuration(st.durationSec);
                  if (st.currentTimeSec > 0 || st.ended) {
                    setCurrentTime(st.currentTimeSec);
                  }
                  if (st.ended) {
                    handleTrackEndedRef.current();
                  }
                },
                onError: () => {
                  if (playbackModeRef.current !== 'youtube') return;
                  const activeTr = currentTrackRef.current;
                  setIsPlaying(false);
                  if (activeTr?.platform === 'youtube-music') {
                    setAudioError(t.player.youtubeEmbedBlocked);
                  }
                },
              });
            }

            const started = await ytRef.current.loadAndPlay(
              videoId,
              volumeRef.current,
              audio.muted,
            );
            if (reqId !== playRequestIdRef.current) return;
            if (started) {
              playbackModeRef.current = 'youtube';
              setPlaybackMode('youtube');
              ytClockRef.current = {
                positionMs: 0,
                updatedAt: performance.now(),
                playing: true,
              };
              setDuration((track.durationMs ?? 0) / 1000);
              setIsPlaying(true);
              setLoadingAudio(false);
              recordPlayedTrack(track);
              return;
            }
          }
        }

        // Path 3: Direct official audio preview URL
        if (track.previewUrl) {
          await startAudioStream(track.previewUrl, 'preview');
          return;
        }

        // Path 4: Automatically resolve a matching official audio preview (no popup/browser player)
        const resp = await fetch(
          `/api/resolve-preview?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`,
        );
        if (reqId !== playRequestIdRef.current) return;
        if (resp.ok) {
          const data = (await resp.json()) as { previewUrl?: string | null };
          if (reqId !== playRequestIdRef.current) return;
          if (data.previewUrl) {
            await startAudioStream(data.previewUrl, 'preview');
            return;
          }
        }

        setPlaybackMode(null);
        setAudioError(
          lang === 'de' ? 'Kein direkter Stream verfügbar' : 'No direct stream available',
        );
      } catch {
        if (reqId === playRequestIdRef.current) {
          setPlaybackMode(null);
          setAudioError(t.player.audioError);
        }
      } finally {
        if (reqId === playRequestIdRef.current) {
          setLoadingAudio(false);
        }
      }
    },
    [
      audio.muted,
      currentTrack,
      destroyHls,
      isPlaying,
      lang,
      playbackMode,
      recordPlayedTrack,
      recordTrackSkip,
      spotifyConnected,
      t.player.audioError,
      t.player.youtubeEmbedBlocked,
    ],
  );

  const togglePlay = useCallback(() => {
    if (!currentTrack || !playbackMode) return;
    if (playbackMode === 'spotify-sdk' && sdkRef.current) {
      if (isPlaying) {
        const elapsed =
          sdkClockRef.current.positionMs +
          (sdkClockRef.current.playing ? performance.now() - sdkClockRef.current.updatedAt : 0);
        sdkClockRef.current = {
          positionMs: elapsed,
          updatedAt: performance.now(),
          playing: false,
        };
        void sdkRef.current.pause();
        setIsPlaying(false);
      } else {
        sdkClockRef.current = {
          positionMs: sdkClockRef.current.positionMs,
          updatedAt: performance.now(),
          playing: true,
        };
        void sdkRef.current.resume();
        setIsPlaying(true);
      }
      return;
    }
    if (playbackMode === 'youtube' && ytRef.current) {
      if (isPlaying) {
        ytRef.current.pause();
        ytClockRef.current.playing = false;
        setIsPlaying(false);
      } else {
        ytRef.current.play();
        ytClockRef.current.updatedAt = performance.now();
        ytClockRef.current.playing = true;
        setIsPlaying(true);
      }
      return;
    }
    if (
      (playbackMode === 'preview' || playbackMode === 'soundcloud') &&
      audioRef.current
    ) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        void audioRef.current
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setAudioError(t.player.audioError));
      }
    }
  }, [currentTrack, isPlaying, playbackMode, t.player.audioError]);

  const handleStop = useCallback(() => {
    playRequestIdRef.current += 1;
    destroyHls();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (sdkRef.current && playbackModeRef.current === 'spotify-sdk') {
      sdkClockRef.current = { positionMs: 0, updatedAt: performance.now(), playing: false };
      void sdkRef.current.pause();
      void sdkRef.current.seek(0);
    }
    if (ytRef.current && playbackModeRef.current === 'youtube') {
      ytClockRef.current = { positionMs: 0, updatedAt: performance.now(), playing: false };
      ytRef.current.stop();
    }
    setLoadingAudio(false);
    setIsPlaying(false);
    setCurrentTime(0);
    playbackOriginRef.current = null;
    setAudioError(null);
  }, [destroyHls]);

  // Stop music automatically when leaving Hate or Love if it originated there
  useEffect(() => {
    const prevPage = prevPageRef.current;
    prevPageRef.current = page;
    if (prevPage === 'hate-or-love' && page !== 'hate-or-love') {
      if (playbackOriginRef.current === 'hate-or-love') {
        handleStop();
      }
    }
  }, [handleStop, page]);

  const handleSeek = useCallback(
    (time: number) => {
      setCurrentTime(time);
      if (playbackMode === 'spotify-sdk' && sdkRef.current) {
        sdkClockRef.current = {
          positionMs: time * 1000,
          updatedAt: performance.now(),
          playing: isPlaying,
        };
        void sdkRef.current.seek(time * 1000);
      } else if (playbackMode === 'youtube' && ytRef.current) {
        ytClockRef.current = {
          positionMs: time * 1000,
          updatedAt: performance.now(),
          playing: isPlaying,
        };
        ytRef.current.seekTo(time);
      } else if (audioRef.current) {
        audioRef.current.currentTime = time;
      }
    },
    [isPlaying, playbackMode],
  );

  const currentQueueIndex = currentTrack
    ? queue.findIndex((item) => item.id === currentTrack.id)
    : -1;

  const playableIndices = useMemo(() => queue.map((_, idx) => idx), [queue]);
  const shuffleEnabled = Boolean(audio.shuffle);
  const repeatMode: RepeatMode = audio.repeatMode ?? 'off';

  const toggleShuffle = useCallback(() => {
    setAudio((prev) => ({ ...prev, shuffle: !prev.shuffle }));
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setAudio((prev) => {
      const current: RepeatMode = prev.repeatMode ?? 'off';
      const next: RepeatMode =
        current === 'off' ? 'all' : current === 'all' ? 'one' : 'off';
      return { ...prev, repeatMode: next };
    });
  }, []);

  const restartCurrentTrack = useCallback(() => {
    const mode = playbackModeRef.current;
    if (currentTrackRef.current) {
      recordTrackRepeat(currentTrackRef.current);
    }
    setCurrentTime(0);
    setAudioError(null);
    if (mode === 'spotify-sdk' && sdkRef.current) {
      sdkClockRef.current = {
        positionMs: 0,
        updatedAt: performance.now(),
        playing: true,
      };
      void sdkRef.current.seek(0).then(() => sdkRef.current?.resume());
      setIsPlaying(true);
      return;
    }
    if (mode === 'youtube' && ytRef.current) {
      ytClockRef.current = {
        positionMs: 0,
        updatedAt: performance.now(),
        playing: true,
      };
      ytRef.current.seekTo(0);
      ytRef.current.play();
      setIsPlaying(true);
      return;
    }
    if ((mode === 'preview' || mode === 'soundcloud') && audioRef.current) {
      audioRef.current.currentTime = 0;
      void audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setAudioError(t.player.audioError));
      return;
    }
    if (currentTrackRef.current) {
      void playTrack(currentTrackRef.current);
    }
  }, [playTrack, recordTrackRepeat, t.player.audioError]);

  const autoQueueEnabled = audio.autoQueueRecommendations !== false;
  const autoSuggestedSet = useMemo(() => new Set(autoSuggestedIds), [autoSuggestedIds]);
  const fetchAndMixRef = useRef<
    (options?: {
      replaceAutoSuggested?: boolean;
      count?: number;
      autoPlayFirst?: boolean;
    }) => Promise<void>
  >(async () => {});

  const playNext = useCallback(
    (naturalEnd = false) => {
      if (!naturalEnd && currentTrackRef.current) {
        const elapsedMs =
          playStartedAtRef.current > 0
            ? performance.now() - playStartedAtRef.current
            : 0;
        recordTrackSkip(currentTrackRef.current, elapsedMs);
      }

      if (playableIndices.length === 0) {
        if (autoQueueEnabled) {
          void fetchAndMixRef.current({
            replaceAutoSuggested: false,
            count: 6,
            autoPlayFirst: true,
          });
        }
        return;
      }

      const upcomingIndices = playableIndices.filter((idx) => idx > currentQueueIndex);

      if (upcomingIndices.length === 0) {
        if (autoQueueEnabled && repeatMode !== 'all') {
          void fetchAndMixRef.current({
            replaceAutoSuggested: false,
            count: 6,
            autoPlayFirst: true,
          });
          return;
        }
      }

      let nextIdx: number;
      if (shuffleEnabled && playableIndices.length > 1) {
        const candidates =
          upcomingIndices.length > 0
            ? upcomingIndices
            : playableIndices.filter((idx) => idx !== currentQueueIndex);
        nextIdx = candidates[Math.floor(Math.random() * candidates.length)] ?? playableIndices[0];
      } else {
        nextIdx = upcomingIndices[0] ?? playableIndices[0];
      }

      const target = queue[nextIdx];
      if (!target) return;
      if (target.id === currentTrackRef.current?.id) {
        restartCurrentTrack();
      } else {
        void playTrack(target);
      }
    },
    [
      autoQueueEnabled,
      currentQueueIndex,
      playTrack,
      playableIndices,
      queue,
      recordTrackSkip,
      repeatMode,
      restartCurrentTrack,
      shuffleEnabled,
    ],
  );

  const playPrev = useCallback(() => {
    if (playableIndices.length === 0) return;
    const prevList = playableIndices.filter((idx) => idx < currentQueueIndex);
    const prevIdx =
      prevList.length > 0 ? prevList[prevList.length - 1] : playableIndices[playableIndices.length - 1];
    const target = queue[prevIdx];
    if (!target) return;
    if (target.id === currentTrackRef.current?.id) {
      restartCurrentTrack();
    } else {
      void playTrack(target);
    }
  }, [currentQueueIndex, playTrack, playableIndices, queue, restartCurrentTrack]);

  const handleTrackEnded = useCallback(() => {
    const now = Date.now();
    if (now - lastEndedAtRef.current < 450) return;
    lastEndedAtRef.current = now;

    const mode: RepeatMode = audio.repeatMode ?? 'off';
    if (mode === 'one') {
      restartCurrentTrack();
      return;
    }
    if (mode === 'all') {
      if (playableIndices.length === 1) {
        restartCurrentTrack();
      } else if (playableIndices.length > 1) {
        playNext(true);
      } else {
        setIsPlaying(false);
      }
      return;
    }

    const hasSequentialNext =
      currentQueueIndex >= 0
        ? playableIndices.some((idx) => idx > currentQueueIndex)
        : playableIndices.length > 0;

    if (hasSequentialNext && (audio.autoPlayNext !== false || autoQueueEnabled)) {
      playNext(true);
      return;
    }

    if (autoQueueEnabled) {
      // Queue finished: fetch fresh taste-matched songs and immediately play the next track
      void fetchAndMixRef.current({
        replaceAutoSuggested: false,
        count: 6,
        autoPlayFirst: true,
      });
      return;
    }

    if (audio.autoPlayNext !== false && shuffleEnabled && playableIndices.length > 1) {
      playNext(true);
      return;
    }
    setIsPlaying(false);
  }, [
    audio.autoPlayNext,
    audio.repeatMode,
    autoQueueEnabled,
    currentQueueIndex,
    playNext,
    playableIndices.length,
    restartCurrentTrack,
    shuffleEnabled,
  ]);

  const handleTrackEndedRef = useRef(handleTrackEnded);
  handleTrackEndedRef.current = handleTrackEnded;

  const upcomingEntries: QueuedEntry[] = useMemo(() => {
    const startIdx = currentQueueIndex >= 0 ? currentQueueIndex + 1 : 0;
    return queue.slice(startIdx).map((track, offset) => ({
      track,
      queueIndex: startIdx + offset,
      isAutoSuggested: autoSuggestedSet.has(track.id),
    }));
  }, [autoSuggestedSet, currentQueueIndex, queue]);

  const tasteProfile = useMemo(
    () =>
      buildTasteProfile({
        favorites,
        recentlyPlayed,
        playlists,
        behaviorStats,
        swipes,
        currentTrack,
        excludeSwiped: true,
      }),
    [behaviorStats, currentTrack, favorites, playlists, recentlyPlayed, swipes],
  );

  const fetchAndMixPersonalizedSongs = useCallback(
    async (options?: {
      replaceAutoSuggested?: boolean;
      count?: number;
      autoPlayFirst?: boolean;
    }) => {
      if (options?.autoPlayFirst) {
        pendingAutoPlayRef.current = true;
      }
      if (queueMixInFlightRef.current) return;
      queueMixInFlightRef.current = true;
      setQueueMixing(true);
      suppressedAutoFillTrackRef.current = null;

      try {
        const replaceAuto = Boolean(options?.replaceAutoSuggested);
        const profile = buildTasteProfile({
          favorites,
          recentlyPlayed,
          playlists,
          behaviorStats,
          swipes,
          currentTrack: currentTrackRef.current,
          excludeSwiped: false,
        });

        const excludeSet = new Set<string>([
          ...recentMixKeysRef.current,
          ...profile.excludeKeys,
        ]);
        if (currentTrackRef.current) {
          excludeSet.add(currentTrackRef.current.id.toLowerCase());
          excludeSet.add(
            buildClientDedupKey(
              currentTrackRef.current.title,
              currentTrackRef.current.artist,
            ),
          );
        }
        queue.forEach((tr, idx) => {
          const isUpcomingAuto =
            replaceAuto &&
            idx > currentQueueIndex &&
            autoSuggestedSet.has(tr.id);
          if (!isUpcomingAuto) {
            excludeSet.add(tr.id.toLowerCase());
            excludeSet.add(buildClientDedupKey(tr.title, tr.artist));
          } else {
            excludeSet.add(tr.id.toLowerCase());
          }
        });

        const resp = await fetch('/api/queue/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            seeds: profile.seeds.slice(0, 60),
            negativeArtists: profile.negativeArtists.slice(0, 30),
            recentSearches: recentSearches.slice(0, 8),
            excludeKeys: Array.from(excludeSet).slice(0, 220),
            platforms: activePlatformIds,
            country: audio.country,
            count: options?.count ?? 8,
          }),
        });

        if (!resp.ok) return;
        const data = (await resp.json()) as QueueRecommendationsResponse;

        if (data.topArtists && data.topArtists.length > 0) {
          setTasteArtists(data.topArtists);
        } else if (data.relatedArtists && data.relatedArtists.length > 0) {
          setTasteArtists(data.relatedArtists);
        }

        const incoming = data.tracks ?? [];
        if (incoming.length === 0) return;

        const incomingKeys = incoming.map((tr) =>
          buildClientDedupKey(tr.title, tr.artist),
        );
        recentMixKeysRef.current = [...incomingKeys, ...recentMixKeysRef.current].slice(
          0,
          80,
        );

        setQueue((prev) => {
          const activeId = currentTrackRef.current?.id;
          const activeIdx = activeId ? prev.findIndex((t) => t.id === activeId) : -1;
          const base = replaceAuto
            ? prev.filter((item, idx) => idx <= activeIdx || !autoSuggestedSet.has(item.id))
            : prev;
          const existingIds = new Set(base.map((t) => t.id));
          const uniqueIncoming = incoming.filter((t) => !existingIds.has(t.id));
          return [...base, ...uniqueIncoming];
        });

        setAutoSuggestedIds((prev) => {
          const base = replaceAuto ? [] : prev;
          return Array.from(new Set([...base, ...incoming.map((t) => t.id)]));
        });

        if ((options?.autoPlayFirst || pendingAutoPlayRef.current) && incoming[0]) {
          pendingAutoPlayRef.current = false;
          void playTrack(incoming[0]);
        }
      } catch {
        pendingAutoPlayRef.current = false;
        // Ignore transient network errors during background queue mixing
      } finally {
        queueMixInFlightRef.current = false;
        setQueueMixing(false);
      }
    },
    [
      activePlatformIds,
      audio.country,
      autoSuggestedSet,
      behaviorStats,
      currentQueueIndex,
      favorites,
      playTrack,
      playlists,
      queue,
      recentSearches,
      recentlyPlayed,
      swipes,
    ],
  );
  fetchAndMixRef.current = fetchAndMixPersonalizedSongs;

  // Automatically refill Queue with taste-matched random songs when enabled and running low
  useEffect(() => {
    if (!autoQueueEnabled) return;
    if (!currentTrack && !queueOpen) return;
    if (suppressedAutoFillTrackRef.current === (currentTrack?.id ?? '__empty__')) {
      return;
    }
    if (upcomingEntries.length >= 3) return;

    const signature = `${currentTrack?.id ?? 'none'}:${upcomingEntries.length}:${queueOpen ? '1' : '0'}`;
    if (lastAutoFillSignatureRef.current === signature) return;
    lastAutoFillSignatureRef.current = signature;

    const timer = window.setTimeout(() => {
      void fetchAndMixPersonalizedSongs({ replaceAutoSuggested: false, count: 6 });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    autoQueueEnabled,
    currentTrack,
    fetchAndMixPersonalizedSongs,
    queueOpen,
    upcomingEntries.length,
  ]);

  const handleAddToQueue = useCallback(
    (track: TrackItem) => {
      if (!currentTrackRef.current) {
        void playTrack(track, [track]);
        return;
      }
      suppressedAutoFillTrackRef.current = null;
      setQueue((prev) => {
        const filtered = prev.filter((item) => item.id !== track.id);
        const curIdx = currentTrackRef.current
          ? filtered.findIndex((item) => item.id === currentTrackRef.current?.id)
          : -1;
        // Insert before auto-suggested tail so user's manual picks play first
        const firstAutoIdx = filtered.findIndex(
          (item, idx) => idx > curIdx && autoSuggestedSet.has(item.id),
        );
        if (firstAutoIdx >= 0) {
          const next = [...filtered];
          next.splice(firstAutoIdx, 0, track);
          return next;
        }
        return [...filtered, track];
      });
      setAutoSuggestedIds((prev) => prev.filter((id) => id !== track.id));
      showToast(t.search.addedToQueue);
    },
    [autoSuggestedSet, playTrack, showToast, t.search.addedToQueue],
  );

  const handlePlayQueueIndex = useCallback(
    (queueIndex: number) => {
      const target = queue[queueIndex];
      if (!target) return;
      void playTrack(target);
    },
    [playTrack, queue],
  );

  const handleRemoveQueueIndex = useCallback((queueIndex: number) => {
    setQueue((prev) => {
      const target = prev[queueIndex];
      if (target) {
        setAutoSuggestedIds((ids) => ids.filter((id) => id !== target.id));
      }
      return prev.filter((_, idx) => idx !== queueIndex);
    });
  }, []);

  const handleMoveQueueIndex = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const handleClearUpcoming = useCallback(() => {
    suppressedAutoFillTrackRef.current = currentTrackRef.current?.id ?? '__empty__';
    setQueue((prev) => {
      const activeId = currentTrackRef.current?.id;
      const activeIdx = activeId ? prev.findIndex((item) => item.id === activeId) : -1;
      return activeIdx >= 0 ? prev.slice(0, activeIdx + 1) : [];
    });
    setAutoSuggestedIds([]);
  }, []);

  // Global keyboard shortcuts (Space = Play/Pause, Arrows = Seek ±5s)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        (tag === 'BUTTON' && e.code === 'Space')
      ) {
        return;
      }
      if (e.code === 'Space' && currentTrack && playbackMode) {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowRight' && playbackMode) {
        const cap = duration || 30;
        handleSeek(Math.min(cap, currentTime + 5));
      } else if (e.code === 'ArrowLeft' && playbackMode) {
        handleSeek(Math.max(0, currentTime - 5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTime, currentTrack, duration, handleSeek, playbackMode, togglePlay]);

  // OS / Windows Media Keys integration
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      if (currentTrack) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album,
          artwork: currentTrack.coverUrl ? [{ src: currentTrack.coverUrl }] : [],
        });
      }
      navigator.mediaSession.setActionHandler('play', () => togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => togglePlay());
      navigator.mediaSession.setActionHandler('stop', () => handleStop());
      navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
      navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
    } catch {
      // Ignore browsers that partially implement mediaSession
    }
  }, [currentTrack, handleStop, playNext, playPrev, togglePlay]);

  // Favorites, Playlists & Hate or Love Swipe mutations (with Firestore sync for verified accounts)
  const toggleFavorite = (track: TrackItem) => {
    const user = authUserRef.current;
    setFavorites((prev) => {
      const exists = prev.some((item) => item.id === track.id);
      if (user?.emailVerified) {
        if (exists) void syncFavoriteDelete(user.uid, track.id);
        else void syncFavoriteUpsert(user.uid, track);
      }
      if (exists) return prev.filter((item) => item.id !== track.id);
      return [track, ...prev];
    });
  };

  const handleSwipe = useCallback(
    (track: TrackItem, verdict: SwipeVerdict) => {
      const entry: SwipeEntry = {
        track,
        verdict,
        swipedAt: new Date().toISOString(),
      };
      setSwipes((prev) => ({ ...prev, [track.id]: entry }));
      const user = authUserRef.current;
      if (user?.emailVerified) {
        void syncSwipeUpsert(user.uid, entry);
      }
      if (verdict === 'love') {
        setFavorites((prev) => {
          if (prev.some((item) => item.id === track.id)) return prev;
          if (user?.emailVerified) {
            void syncFavoriteUpsert(user.uid, track);
          }
          return [track, ...prev];
        });
      }
    },
    [],
  );

  const handleUndoSwipe = useCallback((trackId: string) => {
    setSwipes((prev) => {
      if (!prev[trackId]) return prev;
      const next = { ...prev };
      delete next[trackId];
      return next;
    });
    const user = authUserRef.current;
    if (user?.emailVerified) {
      void syncSwipeDelete(user.uid, trackId);
    }
  }, []);

  const createPlaylist = (name: string): string => {
    const id = `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newPl: Playlist = {
      id,
      name,
      createdAt: new Date().toISOString(),
      tracks: [],
    };
    setPlaylists((prev) => [newPl, ...prev]);
    const user = authUserRef.current;
    if (user?.emailVerified) {
      void syncPlaylistUpsert(user.uid, newPl);
    }
    showToast(
      lang === 'de' ? `Playlist „${name}“ erstellt` : `Created playlist “${name}”`,
    );
    return id;
  };

  const createPlaylistAndAdd = (name: string, track: TrackItem) => {
    const id = `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newPl: Playlist = {
      id,
      name,
      createdAt: new Date().toISOString(),
      tracks: [track],
    };
    setPlaylists((prev) => [newPl, ...prev]);
    const user = authUserRef.current;
    if (user?.emailVerified) {
      void syncPlaylistTrackUpsert(user.uid, newPl, track);
    }
    showToast(
      lang === 'de'
        ? `„${track.title}“ zu neuer Playlist „${name}“ hinzugefügt`
        : `Added “${track.title}” to “${name}”`,
    );
  };

  const updatePlaylist = (
    playlistId: string,
    patch: { name?: string; coverUrl?: string | null },
  ) => {
    const user = authUserRef.current;
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const nextName =
          patch.name !== undefined ? patch.name.trim().slice(0, 120) || pl.name : pl.name;
        const nextCover =
          patch.coverUrl !== undefined ? patch.coverUrl : (pl.coverUrl ?? null);
        const updated: Playlist = { ...pl, name: nextName, coverUrl: nextCover };
        if (user?.emailVerified) {
          void syncPlaylistUpsert(user.uid, updated);
        }
        return updated;
      }),
    );
  };

  const renamePlaylist = (playlistId: string, newName: string) => {
    updatePlaylist(playlistId, { name: newName });
  };

  const deletePlaylist = (playlistId: string) => {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
    const user = authUserRef.current;
    if (user?.emailVerified) {
      void syncPlaylistDelete(user.uid, playlistId);
    }
  };

  const addToPlaylist = (playlistId: string, track: TrackItem) => {
    let addedToName: string | null = null;
    let alreadyThere = false;
    const user = authUserRef.current;
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.tracks.some((tr) => tr.id === track.id)) {
          alreadyThere = true;
          return pl;
        }
        addedToName = pl.name;
        const updated = { ...pl, tracks: [...pl.tracks, track] };
        if (user?.emailVerified) {
          void syncPlaylistTrackUpsert(user.uid, updated, track);
        }
        return updated;
      }),
    );
    if (addedToName) {
      showToast(
        lang === 'de'
          ? `„${track.title}“ zu „${addedToName}“ hinzugefügt`
          : `Added “${track.title}” to “${addedToName}”`,
      );
    } else if (alreadyThere) {
      showToast(
        lang === 'de'
          ? `„${track.title}“ ist bereits in dieser Playlist`
          : `“${track.title}” is already in this playlist`,
      );
    }
  };

  const removeFromPlaylist = (playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, tracks: pl.tracks.filter((tr) => tr.id !== trackId) }
          : pl,
      ),
    );
    const user = authUserRef.current;
    if (user?.emailVerified) {
      void syncPlaylistTrackDelete(user.uid, playlistId, trackId);
    }
  };

  const moveTrackInPlaylist = (
    playlistId: string,
    index: number,
    direction: -1 | 1,
  ) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const target = index + direction;
        if (target < 0 || target >= pl.tracks.length) return pl;
        const copy = [...pl.tracks];
        const [moved] = copy.splice(index, 1);
        copy.splice(target, 0, moved);
        return { ...pl, tracks: copy };
      }),
    );
  };

  const saveSearch = (q: string, sType: SearchType, resultCount: number) => {
    const entry: SavedSearchEntry = {
      id: `sv-${Date.now()}`,
      query: q,
      type: sType,
      savedAt: new Date().toISOString(),
      resultCount,
    };
    setSavedSearches((prev) => [entry, ...prev.filter((e) => !(e.query === q && e.type === sType))].slice(0, 30));
  };

  // Wallpaper handlers
  const recordRecentWallpaper = useCallback((entry: RecentWallpaperEntry) => {
    const prev = recentWallpapersRef.current;
    const deduped = prev.filter((item) => item.id !== entry.id);
    const next = [entry, ...deduped];
    const kept = next.slice(0, 5);
    const evicted = next.slice(5);
    recentWallpapersRef.current = kept;
    setRecentWallpapers(kept);

    const evictedBlobIds: string[] = [];
    for (const old of evicted) {
      if (old.source === 'custom' && old.customBlobId) {
        const blobId = old.customBlobId;
        evictedBlobIds.push(blobId);
        void deleteWallpaperHistoryBlob(blobId).catch(() => {});
        const url = historyUrlsRef.current[blobId];
        if (url) {
          URL.revokeObjectURL(url);
          delete historyUrlsRef.current[blobId];
        }
      }
    }
    if (evictedBlobIds.length > 0) {
      setHistoryCustomUrls((uPrev) => {
        const copy = { ...uPrev };
        for (const blobId of evictedBlobIds) delete copy[blobId];
        return copy;
      });
    }
  }, []);

  const handleUpdateAppearance = useCallback(
    (patch: Partial<AppearanceSettings>) => {
      const prev = appearanceRef.current;
      const nextSource = patch.wallpaperSource ?? prev.wallpaperSource;
      const nextPresetId = patch.wallpaperPresetId ?? prev.wallpaperPresetId;
      setAppearance((current) => ({ ...current, ...patch }));

      const presetChanged =
        (patch.wallpaperSource === 'preset' || patch.wallpaperPresetId !== undefined) &&
        nextSource === 'preset' &&
        Boolean(nextPresetId);
      if (presetChanged && nextPresetId) {
        const preset = PRESET_WALLPAPERS.find((w) => w.id === nextPresetId);
        if (preset) {
          recordRecentWallpaper({
            id: `preset:${preset.id}`,
            source: 'preset',
            presetId: preset.id,
            label: langRef.current === 'de' ? preset.nameDe : preset.nameEn,
            usedAt: new Date().toISOString(),
          });
        }
      }
    },
    [recordRecentWallpaper],
  );

  const handleUploadWallpaper = async (file: File) => {
    await saveCustomWallpaperBlob(file);
    const blobId = `cw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const thumbBlob = await saveWallpaperHistoryBlob(blobId, file).catch(() => null);
    if (customUrlRef.current) {
      URL.revokeObjectURL(customUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    customUrlRef.current = url;
    setCustomWallpaperUrl(url);

    // Use compact JPEG thumbnail URL for history preview (keeps active wallpaper 100% full-res)
    if (thumbBlob) {
      const thumbUrl = URL.createObjectURL(thumbBlob);
      historyUrlsRef.current[blobId] = thumbUrl;
      setHistoryCustomUrls((prev) => ({ ...prev, [blobId]: thumbUrl }));
    }

    setAppearance((prev) => ({
      ...prev,
      themeId: 'custom',
      wallpaperSource: 'custom',
      wallpaperCustomName: file.name,
    }));
    recordRecentWallpaper({
      id: `custom:${blobId}`,
      source: 'custom',
      customBlobId: blobId,
      label: file.name || (langRef.current === 'de' ? 'Eigenes Bild' : 'Custom image'),
      usedAt: new Date().toISOString(),
    });
  };

  const handleSelectRecentWallpaper = useCallback(
    async (entry: RecentWallpaperEntry) => {
      if (entry.source === 'preset' && entry.presetId) {
        const preset = PRESET_WALLPAPERS.find((w) => w.id === entry.presetId);
        if (!preset) return;
        setAppearance((prev) => ({
          ...prev,
          wallpaperSource: 'preset',
          wallpaperPresetId: preset.id,
        }));
        recordRecentWallpaper({
          ...entry,
          label: langRef.current === 'de' ? preset.nameDe : preset.nameEn,
          usedAt: new Date().toISOString(),
        });
        return;
      }
      if (entry.source === 'custom' && entry.customBlobId) {
        const blob = await loadWallpaperHistoryBlob(entry.customBlobId).catch(() => null);
        if (!blob) return;
        await saveCustomWallpaperBlob(blob);
        if (customUrlRef.current) {
          URL.revokeObjectURL(customUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        customUrlRef.current = url;
        setCustomWallpaperUrl(url);
        setAppearance((prev) => ({
          ...prev,
          themeId: 'custom',
          wallpaperSource: 'custom',
          wallpaperCustomName: entry.label,
        }));
        recordRecentWallpaper({
          ...entry,
          usedAt: new Date().toISOString(),
        });
      }
    },
    [recordRecentWallpaper],
  );

  const handleRemoveCustomWallpaper = async () => {
    await deleteCustomWallpaperBlob();
    if (customUrlRef.current) {
      URL.revokeObjectURL(customUrlRef.current);
      customUrlRef.current = null;
    }
    setCustomWallpaperUrl(null);
    setAppearance((prev) => ({
      ...prev,
      wallpaperSource: 'preset',
      wallpaperPresetId: 'obsidian-waves',
      wallpaperCustomName: null,
    }));
    const fallback = PRESET_WALLPAPERS.find((w) => w.id === 'obsidian-waves');
    if (fallback) {
      recordRecentWallpaper({
        id: `preset:${fallback.id}`,
        source: 'preset',
        presetId: fallback.id,
        label: langRef.current === 'de' ? fallback.nameDe : fallback.nameEn,
        usedAt: new Date().toISOString(),
      });
    }
  };

  const handleResetAppearance = async () => {
    setAppearance({ ...DEFAULT_APPEARANCE });
  };

  // JSON backup export/import
  const handleExportBackup = () => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      lang,
      appearance,
      audio,
      enabledPlatforms,
      favorites,
      playlists,
      recentSearches,
      recentlyPlayed,
      savedSearches,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `universal-music-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (jsonText: string): boolean => {
    try {
      const parsed = JSON.parse(jsonText) as Partial<{
        lang: Language;
        appearance: Partial<AppearanceSettings>;
        audio: Partial<AudioSettings>;
        enabledPlatforms: Partial<Record<MusicPlatformId, boolean>>;
        favorites: TrackItem[];
        playlists: Playlist[];
        recentSearches: string[];
        recentlyPlayed: PlayedTrackEntry[];
        savedSearches: SavedSearchEntry[];
      }>;
      if (typeof parsed !== 'object' || parsed === null) return false;
      if (parsed.lang === 'de' || parsed.lang === 'en') setLang(parsed.lang);
      if (parsed.appearance) setAppearance((prev) => ({ ...prev, ...parsed.appearance }));
      if (parsed.audio) setAudio((prev) => ({ ...prev, ...parsed.audio }));
      if (parsed.enabledPlatforms && typeof parsed.enabledPlatforms === 'object') {
        setEnabledPlatforms((prev) => ({ ...prev, ...parsed.enabledPlatforms }));
      }
      if (Array.isArray(parsed.favorites)) {
        setFavorites(parsed.favorites.filter(isValidTrack));
      }
      if (Array.isArray(parsed.playlists)) {
        setPlaylists(
          parsed.playlists.filter(isValidPlaylist).map((pl) => ({
            ...pl,
            tracks: pl.tracks.filter(isValidTrack),
          })),
        );
      }
      if (Array.isArray(parsed.recentSearches)) {
        setRecentSearches(
          parsed.recentSearches.filter(
            (s): s is string => typeof s === 'string' && s.trim().length > 0,
          ),
        );
      }
      if (Array.isArray(parsed.recentlyPlayed)) {
        setRecentlyPlayed(parsed.recentlyPlayed.filter(isValidPlayedEntry));
      }
      if (Array.isArray(parsed.savedSearches)) {
        setSavedSearches(parsed.savedSearches.filter(isValidSavedSearch));
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleClearLibrary = () => {
    setFavorites([]);
    setPlaylists([]);
    setRecentSearches([]);
    setRecentlyPlayed([]);
    setSavedSearches([]);
    setBehaviorStats({});
    setSwipes({});
  };

  // Resolve active wallpaper URL
  const activeWallpaperUrl = useMemo(() => {
    if (appearance.wallpaperSource === 'custom' && customWallpaperUrl) {
      return customWallpaperUrl;
    }
    if (appearance.wallpaperSource === 'preset' && appearance.wallpaperPresetId) {
      return (
        PRESET_WALLPAPERS.find((w) => w.id === appearance.wallpaperPresetId)?.url ?? null
      );
    }
    return null;
  }, [appearance.wallpaperPresetId, appearance.wallpaperSource, customWallpaperUrl]);

  const navItems: Array<{ id: NavPage; label: string; icon: typeof Home }> = [
    { id: 'home', label: t.nav.home, icon: Home },
    { id: 'hate-or-love', label: t.nav.hateOrLove, icon: Flame },
    { id: 'library', label: t.nav.library, icon: Library },
    { id: 'appearance', label: t.nav.appearance, icon: Palette },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const isCurrentFavorite = currentTrack
    ? favorites.some((f) => f.id === currentTrack.id)
    : false;

  const visiblePopular = useMemo(
    () => popular.filter((tr) => enabledPlatforms[tr.platform]),
    [popular, enabledPlatforms],
  );
  const visibleNewReleases = useMemo(
    () => newReleases.filter((tr) => enabledPlatforms[tr.platform]),
    [newReleases, enabledPlatforms],
  );
  const visibleFavorites = useMemo(
    () => favorites.filter((tr) => enabledPlatforms[tr.platform]),
    [favorites, enabledPlatforms],
  );
  const visibleRecentlyPlayed = useMemo(
    () => recentlyPlayed.filter((entry) => enabledPlatforms[entry.track.platform]),
    [recentlyPlayed, enabledPlatforms],
  );

  const previewTracks = useMemo(() => {
    const merged: TrackItem[] = [];
    const seen = new Set<string>();
    for (const tr of [
      ...visibleRecentlyPlayed.map((e) => e.track),
      ...visiblePopular,
      ...visibleNewReleases,
      ...visibleFavorites,
    ]) {
      if (seen.has(tr.id)) continue;
      seen.add(tr.id);
      merged.push(tr);
      if (merged.length >= 8) break;
    }
    return merged;
  }, [visibleFavorites, visibleNewReleases, visiblePopular, visibleRecentlyPlayed]);

  return (
    <div className="relative h-screen w-screen overflow-hidden flex flex-col bg-[var(--um-bg-base)] text-[var(--um-text-primary)]">
      {/* Hidden HTML5 Audio element for direct preview & SoundCloud HLS streaming */}
      <audio
        ref={audioRef}
        onPlay={(e) => {
          if (!audioEngineRef.current && e.currentTarget.crossOrigin) {
            const engine = new UmAudioEngine();
            if (engine.attach(e.currentTarget)) {
              audioEngineRef.current = engine;
              engine.update({
                eqEnabled: Boolean(audio.eqEnabled),
                bands: normalizeEqBands(audio.eqBands),
                boostPlus: Boolean(audio.boostPlus),
              });
            }
          }
          audioEngineRef.current?.resume();
        }}
        onTimeUpdate={(e) => {
          if (
            playbackModeRef.current === 'preview' ||
            playbackModeRef.current === 'soundcloud'
          ) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onLoadedMetadata={(e) => {
          if (
            playbackModeRef.current === 'preview' ||
            playbackModeRef.current === 'soundcloud'
          ) {
            setDuration(e.currentTarget.duration || 0);
          }
        }}
        onEnded={() => {
          if (
            playbackModeRef.current !== 'preview' &&
            playbackModeRef.current !== 'soundcloud'
          ) {
            return;
          }
          handleTrackEndedRef.current();
        }}
        onError={() => {
          if (
            playbackModeRef.current !== 'preview' &&
            playbackModeRef.current !== 'soundcloud'
          ) {
            return;
          }
          setIsPlaying(false);
          setAudioError(t.player.audioError);
        }}
      />

      {/* Full-window custom wallpaper backdrop layer */}
      {activeWallpaperUrl && (() => {
        const offsetX = Math.max(0, Math.min(100, appearance.wallpaperOffsetX ?? 50));
        const offsetY = Math.max(0, Math.min(100, appearance.wallpaperOffsetY ?? 50));
        const zoomPct = Math.max(50, Math.min(250, appearance.wallpaperZoom ?? 100));
        const blurExtraScale =
          appearance.wallpaperBlur > 0 &&
          appearance.wallpaperSize === 'cover' &&
          zoomPct < 108
            ? 1.06
            : 1;
        const effectiveScale = (zoomPct / 100) * blurExtraScale;

        return (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
          >
            <div
              className="w-full h-full"
              style={{
                backgroundImage: `url("${activeWallpaperUrl}")`,
                backgroundSize: appearance.wallpaperSize,
                backgroundPosition: `${offsetX}% ${offsetY}%`,
                backgroundRepeat: 'no-repeat',
                transformOrigin: `${offsetX}% ${offsetY}%`,
                filter: `blur(${appearance.wallpaperBlur}px) brightness(${appearance.wallpaperBrightness / 100})`,
                transform: `scale(${effectiveScale})`,
              }}
            />
            <div
              className={`absolute inset-0 ${
                appearance.themeMode === 'dark' ? 'bg-black/28' : 'bg-white/25'
              }`}
            />
          </div>
        );
      })()}

      {/* Main Desktop Shell */}
      <div className="relative z-10 flex-1 min-h-0 flex">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex w-60 shrink-0 flex-col um-glass border-r border-[var(--um-border)] p-4 gap-6">
          <button
            type="button"
            onClick={() => setPage('home')}
            className="flex items-center gap-2.5 px-2 pt-1 text-left um-accent-ring um-radius-sm"
          >
            <div className="w-8 h-8 rounded-lg um-accent-bg text-[#090b0f] flex items-center justify-center shrink-0">
              <Disc3 className="w-5 h-5" />
            </div>
            <span className="font-display font-bold text-base tracking-tight whitespace-nowrap">
              Universal Music
            </span>
          </button>

          <nav className="flex-1 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPage(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 um-radius-sm text-sm font-medium transition-colors whitespace-nowrap um-accent-ring ${
                    active
                      ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] border border-[var(--um-border-strong)]'
                      : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'um-accent-text' : ''}`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {pwa.updateAvailable && (
            <PWAInstallBanner
              lang={lang}
              pwa={pwa}
              onOpenSettings={() => {
                setSettingsTab('general');
                setPage('settings');
              }}
            />
          )}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative w-64 max-w-[82vw] h-full um-glass-strong p-4 flex flex-col gap-5 z-10">
              <div className="flex items-center justify-between px-1">
                <span className="font-display font-bold text-base">Universal Music</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 um-radius-sm um-hover-surface"
                  aria-label="Menü schließen"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = page === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPage(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 um-radius-sm text-sm font-medium whitespace-nowrap ${
                        active
                          ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                          : 'text-[var(--um-text-secondary)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              {pwa.updateAvailable && (
                <div className="mt-auto">
                  <PWAInstallBanner
                    lang={lang}
                    pwa={pwa}
                    onOpenSettings={() => {
                      setSettingsTab('general');
                      setPage('settings');
                      setMobileMenuOpen(false);
                    }}
                  />
                </div>
              )}
            </aside>
          </div>
        )}

        {/* Right Content Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Centered Transparent Floating Search (no bar/stripe) */}
          <header className="relative z-30 h-16 shrink-0 px-14 md:px-6 flex items-center justify-center bg-transparent">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden absolute left-4 p-2 um-radius-sm um-hover-surface"
              aria-label="Menü öffnen"
            >
              <Menu className="w-5 h-5" />
            </button>

            <TopbarSearch
              value={topbarInput}
              lang={lang}
              placeholder={t.topbar.searchPlaceholder}
              country={audio.country}
              activePlatformKey={activePlatformKey}
              enabledPlatforms={enabledPlatforms}
              onChange={setTopbarInput}
              onSubmitFullSearch={(q) => {
                setPage('search');
                void executeSearch(q, searchType, true);
              }}
              onPlayTrack={(tr, qList) => playTrack(tr, qList)}
              onAddToQueue={handleAddToQueue}
            />
          </header>

          {/* Scrollable Main View */}
          <main className="flex-1 min-h-0 overflow-y-auto um-scroll px-4 sm:px-6 lg:px-8 pt-2">
            <div className="max-w-6xl mx-auto">
              {page === 'home' && (
                <HomeView
                  lang={lang}
                  appearance={appearance}
                  popular={visiblePopular}
                  newReleases={visibleNewReleases}
                  loading={discoverLoading}
                  favorites={visibleFavorites}
                  recentlyPlayed={visibleRecentlyPlayed}
                  recentSearches={recentSearches}
                  playlists={playlists}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  onRefresh={() => void refreshDiscover()}
                  onQuickSearch={(q) => {
                    setPage('search');
                    void executeSearch(q, 'song');
                  }}
                  onOpenRecentlyPlayed={() => {
                    setLibraryTab('recent');
                    setPage('library');
                  }}
                  onOpenDesign={() => setPage('appearance')}
                  onPlayTrack={(tr, qList) => playTrack(tr, qList)}
                  onToggleFavorite={toggleFavorite}
                  onAddToPlaylist={addToPlaylist}
                  onCreatePlaylistAndAdd={createPlaylistAndAdd}
                  onAddToQueue={handleAddToQueue}
                />
              )}

              {page === 'hate-or-love' && (
                <HateOrLoveView
                  lang={lang}
                  country={audio.country}
                  activePlatformIds={activePlatformIds}
                  recentSearches={recentSearches}
                  tasteSeeds={tasteProfile.seeds}
                  negativeArtists={tasteProfile.negativeArtists}
                  baseExcludeKeys={tasteProfile.excludeKeys}
                  tasteSummary={tasteProfile.summary}
                  swipes={swipes}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  onSwipe={handleSwipe}
                  onUndoSwipe={handleUndoSwipe}
                  onPlayTrack={(tr, qList) => playTrack(tr, qList)}
                />
              )}

              {page === 'search' && (
                <SearchView
                  lang={lang}
                  query={searchQuery}
                  searchType={searchType}
                  loading={searchLoading}
                  error={searchError}
                  response={searchResponse}
                  recentSearches={recentSearches}
                  favorites={visibleFavorites}
                  playlists={playlists}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  enabledPlatforms={enabledPlatforms}
                  onQueryChange={setSearchQuery}
                  onTypeChange={setSearchType}
                  onSearch={(q, st, recordHistory) =>
                    void executeSearch(q, st, recordHistory ?? true)
                  }
                  onSaveSearch={saveSearch}
                  onClearHistory={() => setRecentSearches([])}
                  onPlayTrack={(tr, qList) => playTrack(tr, qList)}
                  onToggleFavorite={toggleFavorite}
                  onAddToPlaylist={addToPlaylist}
                  onCreatePlaylistAndAdd={createPlaylistAndAdd}
                  onAddToQueue={handleAddToQueue}
                  onNavigateAccounts={() => {
                    setSettingsTab('platforms');
                    setPage('settings');
                  }}
                />
              )}

              {page === 'library' && (
                <LibraryView
                  lang={lang}
                  initialTab={libraryTab}
                  favorites={favorites}
                  recentlyPlayed={recentlyPlayed}
                  savedSearches={savedSearches}
                  playlists={playlists}
                  currentTrackId={currentTrack?.id ?? null}
                  isPlaying={isPlaying}
                  enabledPlatforms={enabledPlatforms}
                  onPlayTrack={(tr, qList) => playTrack(tr, qList)}
                  onToggleFavorite={toggleFavorite}
                  onAddToPlaylist={addToPlaylist}
                  onCreatePlaylist={createPlaylist}
                  onCreatePlaylistAndAdd={createPlaylistAndAdd}
                  onRenamePlaylist={renamePlaylist}
                  onUpdatePlaylist={updatePlaylist}
                  onDeletePlaylist={deletePlaylist}
                  onRemoveFromPlaylist={removeFromPlaylist}
                  onMoveTrackInPlaylist={moveTrackInPlaylist}
                  onRunSavedSearch={(q, st) => {
                    setPage('search');
                    void executeSearch(q, st);
                  }}
                  onDeleteSavedSearch={(id) =>
                    setSavedSearches((prev) => prev.filter((e) => e.id !== id))
                  }
                  onClearRecentlyPlayed={() => setRecentlyPlayed([])}
                  onAddToQueue={handleAddToQueue}
                />
              )}

              {page === 'appearance' && (
                <AppearanceView
                  lang={lang}
                  appearance={appearance}
                  customWallpaperUrl={customWallpaperUrl}
                  recentWallpapers={recentWallpapers}
                  historyCustomUrls={historyCustomUrls}
                  previewTracks={previewTracks}
                  onUpdate={handleUpdateAppearance}
                  onSelectRecentWallpaper={(entry) => void handleSelectRecentWallpaper(entry)}
                  onUploadWallpaper={handleUploadWallpaper}
                  onRemoveCustomWallpaper={handleRemoveCustomWallpaper}
                  onResetAll={handleResetAppearance}
                />
              )}

              {page === 'settings' && (
                <SettingsView
                  lang={lang}
                  audio={audio}
                  activeTab={settingsTab}
                  statusData={accountsStatus}
                  accountsLoading={accountsLoading}
                  enabledPlatforms={enabledPlatforms}
                  authUser={authUser}
                  authReady={authReady}
                  authBusy={authBusy}
                  authError={authError}
                  authNotice={authNotice}
                  cloudSyncing={cloudSyncing}
                  isAdmin={isAdmin}
                  adminModeEnabled={adminModeEnabled}
                  pwa={pwa}
                  onTabChange={setSettingsTab}
                  onLangChange={setLang}
                  onAudioChange={(patch) => setAudio((prev) => ({ ...prev, ...patch }))}
                  onTogglePlatform={toggleEnabledPlatform}
                  onRefreshAccounts={() => void refreshAccounts()}
                  onGoogleSignIn={() => void handleGoogleSignIn()}
                  onEmailSignIn={(email, password) =>
                    void handleEmailSignIn(email, password)
                  }
                  onEmailRegister={(email, password, displayName) =>
                    void handleEmailRegister(email, password, displayName)
                  }
                  onPasswordReset={(email) => void handlePasswordReset(email)}
                  onResendVerification={() => void handleResendVerification()}
                  onRefreshVerification={() => void handleRefreshVerification()}
                  onGoogleSignOut={() => void handleGoogleSignOut()}
                  onToggleAdminMode={() => void handleToggleAdminMode()}
                  onExportBackup={handleExportBackup}
                  onImportBackup={handleImportBackup}
                  onClearLibrary={handleClearLibrary}
                />
              )}
            </div>
          </main>
        </div>

        {/* Apple Music-style Animated Side Lyrics Window */}
        {lyricsOpen && (
          <LyricsDrawer
            track={currentTrack}
            currentTime={currentTime}
            duration={duration}
            isPlaying={isPlaying}
            playbackMode={playbackMode}
            getPreciseTimeMs={getPreciseTimeMs}
            lang={lang}
            onSeek={handleSeek}
            onClose={() => setLyricsOpen(false)}
          />
        )}

        {/* Side Queue & Personalized Auto-Mix Drawer */}
        {queueOpen && !lyricsOpen && (
          <QueueDrawer
            currentTrack={currentTrack}
            isPlaying={isPlaying}
            shuffle={shuffleEnabled}
            upcomingEntries={upcomingEntries}
            autoMixEnabled={autoQueueEnabled}
            mixing={queueMixing}
            tasteArtists={tasteArtists}
            country={audio.country}
            activePlatformKey={activePlatformKey}
            enabledPlatforms={enabledPlatforms}
            lang={lang}
            onTogglePlay={togglePlay}
            onPlayQueueIndex={handlePlayQueueIndex}
            onRemoveQueueIndex={handleRemoveQueueIndex}
            onMoveQueueIndex={handleMoveQueueIndex}
            onClearUpcoming={handleClearUpcoming}
            onToggleAutoMix={() =>
              setAudio((prev) => ({
                ...prev,
                autoQueueRecommendations: !(prev.autoQueueRecommendations !== false),
              }))
            }
            onMixMore={() =>
              void fetchAndMixPersonalizedSongs({
                replaceAutoSuggested: true,
                count: 8,
              })
            }
            onAddTrackToQueue={handleAddToQueue}
            onClose={() => setQueueOpen(false)}
          />
        )}
      </div>

      {/* Always-mounted YouTube player container (toggling video shows/hides without restarting playback) */}
      {(() => {
        const showVideoStage = Boolean(
          currentTrack?.platform === 'youtube-music' &&
            audio.showYoutubeVideo &&
            playbackMode === 'youtube',
        );
        return (
          <div
            aria-hidden={!showVideoStage}
            className={
              showVideoStage
                ? `fixed bottom-[98px] z-40 um-glass-strong um-radius border border-[var(--um-border-strong)] shadow-2xl overflow-hidden transition-all duration-200 ${
                    lyricsOpen || queueOpen
                      ? 'right-4 md:right-[400px] lg:right-[440px]'
                      : 'right-4 sm:right-6'
                  } ${ytVideoExpanded ? 'w-[92vw] sm:w-[540px]' : 'w-[310px] sm:w-[360px]'}`
                : 'fixed bottom-24 right-4 w-[320px] h-[180px] opacity-0 pointer-events-none invisible -z-10'
            }
          >
            {showVideoStage && currentTrack && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--um-border)] bg-black/30">
                <div className="flex items-center gap-2 min-w-0">
                  <Video className="w-3.5 h-3.5 um-accent-text shrink-0" />
                  <span className="text-xs font-medium text-[var(--um-text-primary)] truncate">
                    {currentTrack.title}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setYtVideoExpanded((v) => !v)}
                    className="p-1 um-radius-sm text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface"
                    title={ytVideoExpanded ? t.player.shrinkVideo : t.player.expandVideo}
                    aria-label={ytVideoExpanded ? t.player.shrinkVideo : t.player.expandVideo}
                  >
                    {ytVideoExpanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudio((prev) => ({ ...prev, showYoutubeVideo: false }))}
                    className="p-1 um-radius-sm text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface"
                    title={t.player.hideVideo}
                    aria-label={t.player.hideVideo}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
            <div className={showVideoStage ? 'aspect-video w-full bg-black' : 'w-full h-full'}>
              <div ref={ytHostRef} className="w-full h-full" />
            </div>
          </div>
        );
      })()}

      {/* Persistent Bottom Player */}
      <div className="relative z-20">
        <PlayerBar
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          loadingAudio={loadingAudio}
          canControlPlayback={Boolean(playbackMode)}
          playbackMode={playbackMode}
          currentTime={currentTime}
          duration={duration}
          volume={audio.volume}
          muted={audio.muted}
          audioError={audioError}
          isFavorite={isCurrentFavorite}
          canSkipPrev={playableIndices.length > 0}
          canSkipNext={playableIndices.length > 0 || (Boolean(currentTrack) && autoQueueEnabled)}
          shuffle={shuffleEnabled}
          repeatMode={repeatMode}
          lyricsOpen={lyricsOpen}
          queueOpen={queueOpen}
          queueUpcomingCount={upcomingEntries.length}
          showYoutubeVideo={Boolean(audio.showYoutubeVideo)}
          lang={lang}
          onTogglePlay={togglePlay}
          onToggleShuffle={toggleShuffle}
          onCycleRepeat={cycleRepeatMode}
          onPrev={playPrev}
          onNext={() => playNext(false)}
          onSeek={handleSeek}
          onVolumeChange={(val) =>
            setAudio((prev) => ({ ...prev, volume: val, muted: val === 0 }))
          }
          onToggleMute={() => setAudio((prev) => ({ ...prev, muted: !prev.muted }))}
          onToggleFavorite={() => currentTrack && toggleFavorite(currentTrack)}
          onToggleLyrics={() =>
            setLyricsOpen((v) => {
              const next = !v;
              if (next) setQueueOpen(false);
              return next;
            })
          }
          onToggleQueue={() =>
            setQueueOpen((v) => {
              const next = !v;
              if (next) setLyricsOpen(false);
              return next;
            })
          }
          onToggleYoutubeVideo={() =>
            setAudio((prev) => ({ ...prev, showYoutubeVideo: !prev.showYoutubeVideo }))
          }
        />
      </div>

      {/* First-Run Onboarding Dialog */}
      {showOnboarding && (
        <OnboardingModal
          lang={lang}
          enabledPlatforms={enabledPlatforms}
          accountsStatus={accountsStatus}
          onTogglePlatform={toggleEnabledPlatform}
          onOpenAccounts={() => finishOnboarding(true)}
          onFinish={() => finishOnboarding(false)}
        />
      )}

      {/* Subtle confirmation toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 right-5 z-50 um-glass-strong um-radius-sm px-4 py-2.5 text-xs font-medium text-[var(--um-text-primary)] shadow-2xl border border-[var(--um-accent)]/50"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
