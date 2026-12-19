import type { AppearanceSettings, MusicPlatformId } from '../types';

export interface PresetWallpaper {
  id: string;
  nameDe: string;
  nameEn: string;
  url: string;
  accentSuggestion: string;
}

export const PRESET_WALLPAPERS: PresetWallpaper[] = [
  {
    id: 'obsidian-waves',
    nameDe: 'Obsidian Wellen',
    nameEn: 'Obsidian Waves',
    url: '/src/assets/images/wallpaper_obsidian_waves_1797642524042.jpg',
    accentSuggestion: '#d99b52',
  },
  {
    id: 'midnight-horizon',
    nameDe: 'Nordischer Fjord',
    nameEn: 'Nordic Horizon',
    url: '/src/assets/images/wallpaper_midnight_horizon_1797642526035.jpg',
    accentSuggestion: '#60a5fa',
  },
  {
    id: 'vinyl-studio',
    nameDe: 'Vinyl Studio',
    nameEn: 'Vinyl Studio',
    url: '/src/assets/images/wallpaper_vinyl_studio_1797642525906.jpg',
    accentSuggestion: '#e08e45',
  },
  {
    id: 'forest-mist',
    nameDe: 'Nebelwald',
    nameEn: 'Forest Mist',
    url: '/src/assets/images/wallpaper_forest_mist_1797642525682.jpg',
    accentSuggestion: '#34d399',
  },
];

export interface AccentSwatch {
  name: string;
  hex: string;
}

export const ACCENT_SWATCHES: AccentSwatch[] = [
  { name: 'Spotify Emerald', hex: '#1db954' },
  { name: 'Apple Crimson', hex: '#fa243c' },
  { name: 'Discord Blurple', hex: '#5865f2' },
  { name: 'Warm Amber', hex: '#d99b52' },
  { name: 'Nordic Blue', hex: '#3b82f6' },
  { name: 'SoundCloud Orange', hex: '#ff5500' },
  { name: 'Ocean Cyan', hex: '#06b6d4' },
  { name: 'Soft Rose', hex: '#f43f5e' },
];

export interface ThemePreset {
  id: string;
  nameDe: string;
  nameEn: string;
  descriptionDe: string;
  descriptionEn: string;
  patch: Partial<AppearanceSettings>;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'obsidian-glass',
    nameDe: 'Obsidian Glass',
    nameEn: 'Obsidian Glass',
    descriptionDe: 'Dunkles Studio-Glas über akustischen Wellen',
    descriptionEn: 'Dark studio glass over acoustic waves',
    patch: {
      themeMode: 'dark',
      accentColor: '#d99b52',
      panelOpacity: 0.68,
      glassEnabled: true,
      borderRadius: 14,
      wallpaperSource: 'preset',
      wallpaperPresetId: 'obsidian-waves',
      wallpaperBlur: 6,
      wallpaperBrightness: 78,
    },
  },
  {
    id: 'midnight-spotify',
    nameDe: 'Midnight Green',
    nameEn: 'Midnight Green',
    descriptionDe: 'Sattes Dunkel mit klassischem Emerald-Akzent',
    descriptionEn: 'Deep dark surfaces with emerald accent',
    patch: {
      themeMode: 'dark',
      accentColor: '#1db954',
      panelOpacity: 0.78,
      glassEnabled: true,
      borderRadius: 12,
      wallpaperSource: 'preset',
      wallpaperPresetId: 'forest-mist',
      wallpaperBlur: 12,
      wallpaperBrightness: 56,
    },
  },
  {
    id: 'nordic-blurple',
    nameDe: 'Nordic Discord',
    nameEn: 'Nordic Discord',
    descriptionDe: 'Kühles Schieferblau mit transparenten Panels',
    descriptionEn: 'Cool slate blue with translucent panels',
    patch: {
      themeMode: 'dark',
      accentColor: '#5865f2',
      panelOpacity: 0.62,
      glassEnabled: true,
      borderRadius: 16,
      wallpaperSource: 'preset',
      wallpaperPresetId: 'midnight-horizon',
      wallpaperBlur: 8,
      wallpaperBrightness: 72,
    },
  },
  {
    id: 'vinyl-warmth',
    nameDe: 'Analog Vinyl',
    nameEn: 'Analog Vinyl',
    descriptionDe: 'Warmes Holzstudio mit sanfter Unschärfe',
    descriptionEn: 'Warm analog studio with gentle blur',
    patch: {
      themeMode: 'dark',
      accentColor: '#e08e45',
      panelOpacity: 0.66,
      glassEnabled: true,
      borderRadius: 10,
      wallpaperSource: 'preset',
      wallpaperPresetId: 'vinyl-studio',
      wallpaperBlur: 10,
      wallpaperBrightness: 64,
    },
  },
  {
    id: 'light-frost',
    nameDe: 'Helles Glas',
    nameEn: 'Light Frost',
    descriptionDe: 'Minimalistisches helles Milchglas-Design',
    descriptionEn: 'Minimalist frosted light glass theme',
    patch: {
      themeMode: 'light',
      accentColor: '#fa243c',
      panelOpacity: 0.78,
      glassEnabled: true,
      borderRadius: 14,
      wallpaperSource: 'preset',
      wallpaperPresetId: 'forest-mist',
      wallpaperBlur: 18,
      wallpaperBrightness: 118,
    },
  },
  {
    id: 'minimal-solid',
    nameDe: 'Minimal Solid',
    nameEn: 'Minimal Solid',
    descriptionDe: 'Ablenkungsfreies dunkles Design ohne Hintergrundbild',
    descriptionEn: 'Distraction-free solid dark theme',
    patch: {
      themeMode: 'dark',
      accentColor: '#f4f4f6',
      panelOpacity: 0.96,
      glassEnabled: false,
      borderRadius: 10,
      wallpaperSource: 'none',
      wallpaperPresetId: null,
      wallpaperBlur: 0,
      wallpaperBrightness: 100,
    },
  },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  themeId: 'obsidian-glass',
  themeMode: 'dark',
  accentColor: '#d99b52',
  panelOpacity: 0.66,
  glassEnabled: true,
  borderRadius: 14,
  wallpaperSource: 'preset',
  wallpaperPresetId: 'obsidian-waves',
  wallpaperSize: 'cover',
  wallpaperPosition: 'center',
  wallpaperOffsetX: 50,
  wallpaperOffsetY: 50,
  wallpaperZoom: 100,
  wallpaperBlur: 4,
  wallpaperBrightness: 82,
  wallpaperCustomName: null,
  homeLayout: 'editorial',
  homeColumns: 5,
  homeShowRecentlyPlayed: true,
  homeShowRecentSearches: true,
  homeShowPopular: true,
  homeShowNewReleases: true,
  homeShowFavorites: true,
};

export const PLATFORM_META: Record<
  MusicPlatformId,
  {
    label: string;
    shortLabel: string;
    color: string;
  }
> = {
  'apple-music': {
    label: 'Apple Music',
    shortLabel: 'Apple',
    color: '#fa243c',
  },
  spotify: {
    label: 'Spotify',
    shortLabel: 'Spotify',
    color: '#1db954',
  },
  soundcloud: {
    label: 'SoundCloud',
    shortLabel: 'SoundCloud',
    color: '#ff5500',
  },
  'youtube-music': {
    label: 'YouTube Music',
    shortLabel: 'YT Music',
    color: '#ff0033',
  },
  deezer: {
    label: 'Deezer',
    shortLabel: 'Deezer',
    color: '#a238ff',
  },
  tidal: {
    label: 'Tidal',
    shortLabel: 'Tidal',
    color: '#18181b',
  },
};

export const ALL_PLATFORM_IDS: MusicPlatformId[] = [
  'spotify',
  'soundcloud',
  'apple-music',
  'youtube-music',
  'deezer',
];

export const DEFAULT_ENABLED_PLATFORMS: Record<MusicPlatformId, boolean> = {
  spotify: true,
  soundcloud: true,
  'apple-music': true,
  'youtube-music': true,
  deezer: false,
  tidal: false,
};
