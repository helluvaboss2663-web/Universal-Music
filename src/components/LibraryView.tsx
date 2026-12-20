import {
  Bookmark,
  Check,
  Heart,
  History,
  ImagePlus,
  Link2,
  ListMusic,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  Language,
  MusicPlatformId,
  PlayedTrackEntry,
  Playlist,
  SavedSearchEntry,
  SearchType,
  TrackItem,
} from '../types';
import { getCopy } from '../lib/i18n';
import { PLATFORM_META } from '../lib/presets';
import { CoverArt, PlatformMark } from './PlatformMark';
import { TrackRow } from './TrackRow';

export type LibraryTab = 'playlists' | 'recent' | 'favorites' | 'saved';

interface LibraryViewProps {
  lang: Language;
  initialTab?: LibraryTab;
  favorites: TrackItem[];
  recentlyPlayed: PlayedTrackEntry[];
  savedSearches: SavedSearchEntry[];
  playlists: Playlist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  enabledPlatforms: Record<MusicPlatformId, boolean>;
  onPlayTrack: (track: TrackItem, queue: TrackItem[]) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onAddToPlaylist: (playlistId: string, track: TrackItem) => void;
  onCreatePlaylist: (name: string) => string;
  onCreatePlaylistAndAdd: (name: string, track: TrackItem) => void;
  onRenamePlaylist: (playlistId: string, newName: string) => void;
  onUpdatePlaylist?: (
    playlistId: string,
    patch: { name?: string; coverUrl?: string | null },
  ) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onRemoveFromPlaylist: (playlistId: string, trackId: string) => void;
  onMoveTrackInPlaylist: (playlistId: string, index: number, direction: -1 | 1) => void;
  onRunSavedSearch: (query: string, type: SearchType) => void;
  onDeleteSavedSearch: (id: string) => void;
  onClearRecentlyPlayed: () => void;
  onAddToQueue?: (track: TrackItem) => void;
}

function PlaylistMosaic({
  tracks,
  coverUrl,
  sizeClass = 'w-14 h-14',
}: {
  tracks: TrackItem[];
  coverUrl?: string | null;
  sizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  if (coverUrl && !imgFailed) {
    return (
      <div
        className={`${sizeClass} shrink-0 um-radius-sm overflow-hidden border border-[var(--um-border)] bg-black/30`}
      >
        <img
          src={coverUrl}
          alt="Playlist Cover"
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  const covers = tracks
    .map((tr) => tr.coverUrl)
    .filter((url): url is string => Boolean(url))
    .slice(0, 4);

  if (covers.length === 0) {
    return (
      <div
        className={`${sizeClass} shrink-0 um-radius-sm bg-black/25 dark:bg-white/10 border border-[var(--um-border)] flex items-center justify-center text-[var(--um-text-muted)]`}
      >
        <ListMusic className="w-6 h-6" />
      </div>
    );
  }

  if (covers.length < 4) {
    return <CoverArt src={covers[0]} alt="Playlist Cover" sizeClass={sizeClass} />;
  }

  return (
    <div
      className={`${sizeClass} shrink-0 um-radius-sm overflow-hidden border border-[var(--um-border)] grid grid-cols-2 grid-rows-2 bg-black/30`}
    >
      {covers.map((url, idx) => (
        <img
          key={`${url}-${idx}`}
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      ))}
    </div>
  );
}

async function resizePlaylistCoverFile(file: File): Promise<string> {
  const mime = (file.type || '').toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mime)) {
    throw new Error('Bitte ein PNG-, JPG- oder WEBP-Bild wählen.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'));
      el.src = objectUrl;
    });
    const maxDim = 320;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 320) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 320) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas wird nicht unterstützt.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Encode compact JPEG so it stays safely under Firestore 120KB limit
    let quality = 0.84;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > 110_000 && quality > 0.45) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    if (dataUrl.length > 118_000) {
      throw new Error('Bilddatei ist zu groß. Bitte ein kleineres Bild verwenden.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function formatPlayedTime(iso: string, lang: Language): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return lang === 'de' ? 'Gerade eben' : 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'de' ? `vor ${diffMin} Min.` : `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return lang === 'de' ? `vor ${diffHours} Std.` : `${diffHours}h ago`;
  return new Date(ts).toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-US', {
    day: '2-digit',
    month: '2-digit',
  });
}

export function LibraryView({
  lang,
  initialTab = 'playlists',
  favorites,
  recentlyPlayed,
  savedSearches,
  playlists,
  currentTrackId,
  isPlaying,
  enabledPlatforms,
  onPlayTrack,
  onToggleFavorite,
  onAddToPlaylist,
  onCreatePlaylist,
  onCreatePlaylistAndAdd,
  onRenamePlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onRemoveFromPlaylist,
  onMoveTrackInPlaylist,
  onRunSavedSearch,
  onDeleteSavedSearch,
  onClearRecentlyPlayed,
  onAddToQueue,
}: LibraryViewProps) {
  const t = getCopy(lang);
  const [tab, setTab] = useState<LibraryTab>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    playlists[0]?.id ?? null,
  );
  const [editingProfile, setEditingProfile] = useState(false);
  const [editNameValue, setEditNameValue] = useState('');
  const [editCoverValue, setEditCoverValue] = useState<string | null>(null);
  const [editCoverUrlInput, setEditCoverUrlInput] = useState('');
  const [editCoverError, setEditCoverError] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [platformFilter, setPlatformFilter] = useState<MusicPlatformId | 'all'>('all');

  // Direct cross-platform link importer
  const [linkInput, setLinkInput] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkSuccess, setLinkSuccess] = useState<string | null>(null);

  const selectedPlaylist =
    playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null;
  const favIds = new Set(favorites.map((f) => f.id));

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    const createdId = onCreatePlaylist(trimmed);
    setSelectedPlaylistId(createdId);
    setNewPlaylistName('');
  };

  const handleStartEditProfile = () => {
    if (!selectedPlaylist) return;
    setEditNameValue(selectedPlaylist.name);
    setEditCoverValue(selectedPlaylist.coverUrl ?? null);
    setEditCoverUrlInput(
      selectedPlaylist.coverUrl && /^https?:\/\//i.test(selectedPlaylist.coverUrl)
        ? selectedPlaylist.coverUrl
        : '',
    );
    setEditCoverError(null);
    setEditingProfile(true);
  };

  const handleCoverFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setEditCoverError(null);
    try {
      const dataUrl = await resizePlaylistCoverFile(file);
      setEditCoverValue(dataUrl);
      setEditCoverUrlInput('');
    } catch (err) {
      setEditCoverError(err instanceof Error ? err.message : 'Bild konnte nicht geladen werden.');
    }
  };

  const handleConfirmProfileEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlaylist) return;
    const trimmedName = editNameValue.trim();
    if (!trimmedName) return;

    let finalCover = editCoverValue;
    const typedUrl = editCoverUrlInput.trim();
    if (typedUrl) {
      if (!/^https?:\/\//i.test(typedUrl)) {
        setEditCoverError(
          lang === 'de'
            ? 'Bitte eine gültige https:// Bild-URL eingeben.'
            : 'Please enter a valid https:// image URL.',
        );
        return;
      }
      finalCover = typedUrl;
    }

    if (onUpdatePlaylist) {
      onUpdatePlaylist(selectedPlaylist.id, { name: trimmedName, coverUrl: finalCover ?? null });
    } else {
      onRenamePlaylist(selectedPlaylist.id, trimmedName);
    }
    setEditingProfile(false);
    setEditCoverError(null);
  };

  const handleAddByLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlaylist || !linkInput.trim()) return;

    setLinkLoading(true);
    setLinkError(null);
    setLinkSuccess(null);

    try {
      const resp = await fetch('/api/resolve-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: linkInput.trim() }),
      });
      const data = (await resp.json()) as { track?: TrackItem; error?: string };
      if (!resp.ok || !data.track) {
        throw new Error(data.error || 'Link konnte nicht hinzugefügt werden.');
      }
      onAddToPlaylist(selectedPlaylist.id, data.track);
      setLinkInput('');
      setLinkSuccess(
        lang === 'de'
          ? `„${data.track.title}“ (${PLATFORM_META[data.track.platform].label}) hinzugefügt`
          : `Added “${data.track.title}” (${PLATFORM_META[data.track.platform].label})`,
      );
      window.setTimeout(() => setLinkSuccess(null), 3000);
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : 'Fehler beim Importieren des Links.',
      );
    } finally {
      setLinkLoading(false);
    }
  };

  const visibleFavorites = favorites.filter((tr) => enabledPlatforms[tr.platform]);
  const visibleRecentlyPlayed = recentlyPlayed.filter(
    (entry) => enabledPlatforms[entry.track.platform],
  );
  const visibleRecentTracks = visibleRecentlyPlayed.map((entry) => entry.track);
  const visiblePlaylistTracks = selectedPlaylist
    ? selectedPlaylist.tracks.filter((tr) => enabledPlatforms[tr.platform])
    : [];

  const playlistPlatforms = Array.from(
    new Set(visiblePlaylistTracks.map((tr) => tr.platform)),
  );

  const filteredPlaylistTracks = visiblePlaylistTracks.filter(
    (tr) => platformFilter === 'all' || tr.platform === platformFilter,
  );

  return (
    <div className="space-y-6 pb-8">
      <section className="um-glass um-radius p-6 space-y-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--um-text-primary)]">
            {t.library.title}
          </h1>
          <p className="text-sm text-[var(--um-text-secondary)]">
            {lang === 'de'
              ? 'Erstelle gemischte Playlists mit Songs von Spotify, SoundCloud, Apple Music, YouTube Music, Deezer und Tidal – per Suche oder direktem Link.'
              : t.library.subtitle}
          </p>
        </div>

        {/* Tab buttons */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 um-radius-sm bg-black/15 dark:bg-white/5 border border-[var(--um-border)]">
          <button
            type="button"
            onClick={() => setTab('playlists')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              tab === 'playlists'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>{t.library.tabPlaylists}</span>
            <span className="font-mono-num opacity-65">{playlists.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('recent')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              tab === 'recent'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{t.library.tabRecentlyPlayed}</span>
            <span className="font-mono-num opacity-65">{visibleRecentlyPlayed.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              tab === 'favorites'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            <Heart className="w-3.5 h-3.5" />
            <span>{t.library.tabFavorites}</span>
            <span className="font-mono-num opacity-65">{visibleFavorites.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium um-radius-sm transition-colors whitespace-nowrap um-accent-ring ${
              tab === 'saved'
                ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                : 'text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>{t.library.tabSavedSearches}</span>
            <span className="font-mono-num opacity-65">{savedSearches.length}</span>
          </button>
        </div>
      </section>

      {/* Playlists Tab */}
      {tab === 'playlists' && (
        <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-5 items-start">
          <aside className="um-glass um-radius p-4 space-y-4">
            <form onSubmit={handleCreatePlaylist} className="flex gap-2">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder={t.library.playlistPlaceholder}
                className="flex-1 min-w-0 px-3 py-2 um-radius-sm bg-black/20 dark:bg-black/40 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)]"
              />
              <button
                type="submit"
                disabled={!newPlaylistName.trim()}
                className="p-2 um-radius-sm um-accent-bg text-[#090b0f] disabled:opacity-40 um-accent-ring"
                title={t.library.create}
                aria-label={t.library.create}
              >
                <Plus className="w-4 h-4" />
              </button>
            </form>

            {playlists.length === 0 ? (
              <p className="text-xs text-[var(--um-text-muted)] py-5 text-center leading-relaxed">
                {lang === 'de'
                  ? 'Erstelle oben deine erste gemischte Playlist für Songs aus Spotify, SoundCloud, Apple Music & YouTube Music.'
                  : t.library.emptyPlaylists}
              </p>
            ) : (
              <div className="space-y-1.5">
                {playlists.map((pl) => {
                  const active = selectedPlaylist?.id === pl.id;
                  const visibleCount = pl.tracks.filter((tr) => enabledPlatforms[tr.platform]).length;
                  const uniquePlatforms = Array.from(
                    new Set(
                      pl.tracks
                        .filter((tr) => enabledPlatforms[tr.platform])
                        .map((tr) => tr.platform),
                    ),
                  );
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlaylistId(pl.id);
                        setPlatformFilter('all');
                        setEditingProfile(false);
                      }}
                      className={`w-full text-left p-2 um-radius-sm flex items-center gap-3 transition-colors border ${
                        active
                          ? 'bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)] border-[var(--um-border-strong)]'
                          : 'text-[var(--um-text-secondary)] um-hover-surface border-transparent'
                      }`}
                    >
                      <PlaylistMosaic
                        tracks={pl.tracks.filter((tr) => enabledPlatforms[tr.platform])}
                        coverUrl={pl.coverUrl}
                        sizeClass="w-11 h-11"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">{pl.name}</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono-num text-[11px] text-[var(--um-text-muted)]">
                            {visibleCount}
                          </span>
                          {uniquePlatforms.length > 0 && (
                            <span className="flex items-center gap-1 ml-1">
                              {uniquePlatforms.map((pid) => (
                                <PlatformMark key={pid} platform={pid} size={11} />
                              ))}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>

          <section className="um-glass um-radius p-5 sm:p-6 space-y-5">
            {!selectedPlaylist ? (
              <div className="py-12 text-center space-y-3 max-w-md mx-auto">
                <ListMusic className="w-8 h-8 mx-auto text-[var(--um-text-muted)]" />
                <h2 className="text-base font-semibold text-[var(--um-text-primary)]">
                  {lang === 'de' ? 'Noch keine Playlist erstellt' : t.library.emptyPlaylists}
                </h2>
                <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed">
                  {lang === 'de'
                    ? 'Gib links einen Namen ein (z. B. „Night Drive“) und füge danach Songs von Spotify, SoundCloud, Apple Music oder YouTube Music zusammen.'
                    : t.library.emptyPlaylistTracks}
                </p>
              </div>
            ) : (
              <>
                {/* Playlist Header with Editable Profile Cover & Name */}
                <div className="space-y-4 pb-4 border-b border-[var(--um-border)]">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="flex items-center gap-4 min-w-0">
                      <button
                        type="button"
                        onClick={handleStartEditProfile}
                        title={
                          lang === 'de' ? 'Playlist-Profil bearbeiten' : 'Edit playlist profile'
                        }
                        className="group relative shrink-0 um-radius-sm overflow-hidden um-accent-ring"
                      >
                        <PlaylistMosaic
                          tracks={visiblePlaylistTracks}
                          coverUrl={selectedPlaylist.coverUrl}
                          sizeClass="w-20 h-20"
                        />
                        <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <ImagePlus className="w-5 h-5" />
                        </span>
                      </button>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <h2 className="text-xl sm:text-2xl font-bold text-[var(--um-text-primary)] truncate">
                            {selectedPlaylist.name}
                          </h2>
                          <button
                            type="button"
                            onClick={handleStartEditProfile}
                            className="inline-flex items-center gap-1 px-2 py-1 um-radius-sm text-xs text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface shrink-0 border border-transparent hover:border-[var(--um-border)]"
                            title={
                              lang === 'de'
                                ? 'Profil & Cover bearbeiten'
                                : 'Edit profile & cover'
                            }
                            aria-label={
                              lang === 'de'
                                ? 'Profil & Cover bearbeiten'
                                : 'Edit profile & cover'
                            }
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">
                              {lang === 'de' ? 'Profil' : 'Edit'}
                            </span>
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--um-text-muted)]">
                          <span className="font-mono-num">
                            {t.library.tracksCount(visiblePlaylistTracks.length)}
                          </span>
                          {playlistPlatforms.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1.5">
                                {playlistPlatforms.map((pid) => (
                                  <span
                                    key={pid}
                                    className="inline-flex items-center gap-1 text-[var(--um-text-secondary)]"
                                  >
                                    <PlatformMark platform={pid} size={13} />
                                    <span>{PLATFORM_META[pid]?.shortLabel ?? pid}</span>
                                  </span>
                                ))}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                    {visiblePlaylistTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTrack(visiblePlaylistTracks[0], visiblePlaylistTracks)
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{t.library.playAll}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeletePlaylist(selectedPlaylist.id)}
                      className="inline-flex items-center gap-1 px-3 py-2 um-radius-sm border border-[var(--um-border)] text-xs text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.library.delete}</span>
                    </button>
                  </div>
                  </div>

                  {editingProfile && (
                    <form
                      onSubmit={handleConfirmProfileEdit}
                      className="p-4 um-radius-sm bg-black/20 dark:bg-black/30 border border-[var(--um-border-strong)] space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--um-text-secondary)]">
                          {lang === 'de'
                            ? 'Playlist-Profil bearbeiten'
                            : 'Edit playlist profile'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProfile(false);
                            setEditCoverError(null);
                          }}
                          className="p-1 um-radius-sm text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)] um-hover-surface"
                          aria-label={lang === 'de' ? 'Schließen' : 'Close'}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-4">
                        <div className="flex flex-col items-center gap-2 shrink-0">
                          <PlaylistMosaic
                            tracks={visiblePlaylistTracks}
                            coverUrl={editCoverUrlInput.trim() || editCoverValue}
                            sizeClass="w-24 h-24"
                          />
                          <input
                            ref={coverInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handleCoverFileSelected(file);
                            }}
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => coverInputRef.current?.click()}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 um-radius-sm bg-[var(--um-panel-elevated)] border border-[var(--um-border)] text-[11px] font-medium text-[var(--um-text-primary)] hover:border-[var(--um-accent)]"
                            >
                              <ImagePlus className="w-3.5 h-3.5 um-accent-text" />
                              <span>{lang === 'de' ? 'Bild' : 'Upload'}</span>
                            </button>
                            {(editCoverValue || editCoverUrlInput.trim()) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditCoverValue(null);
                                  setEditCoverUrlInput('');
                                  setEditCoverError(null);
                                }}
                                title={
                                  lang === 'de'
                                    ? 'Zurück zur Auto-Collage'
                                    : 'Reset to auto collage'
                                }
                                className="inline-flex items-center gap-1 px-2 py-1.5 um-radius-sm border border-[var(--um-border)] text-[11px] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex-1 min-w-0 space-y-3">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-[var(--um-text-secondary)]">
                              {lang === 'de' ? 'Playlist-Name' : 'Playlist name'}
                            </span>
                            <input
                              type="text"
                              value={editNameValue}
                              onChange={(e) => setEditNameValue(e.target.value)}
                              maxLength={120}
                              autoFocus
                              placeholder={lang === 'de' ? 'Playlist-Name' : 'Playlist name'}
                              className="w-full px-3 py-2 um-radius-sm bg-black/25 dark:bg-white/5 border border-[var(--um-border)] text-sm text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)]"
                            />
                          </label>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-[var(--um-text-secondary)]">
                              {lang === 'de'
                                ? 'Oder Bild-URL (https://...)'
                                : 'Or image URL (https://...)'}
                            </span>
                            <input
                              type="url"
                              value={editCoverUrlInput}
                              onChange={(e) => {
                                setEditCoverUrlInput(e.target.value);
                                if (editCoverError) setEditCoverError(null);
                              }}
                              placeholder="https://..."
                              className="w-full px-3 py-2 um-radius-sm bg-black/25 dark:bg-white/5 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)]"
                            />
                          </label>

                          {(() => {
                            const uniqueTrackCovers = Array.from(
                              new Set(
                                visiblePlaylistTracks
                                  .map((tr) => tr.coverUrl)
                                  .filter((u): u is string => Boolean(u)),
                              ),
                            ).slice(0, 8);
                            if (uniqueTrackCovers.length === 0) return null;
                            const activeCover = editCoverUrlInput.trim() || editCoverValue;
                            return (
                              <div className="space-y-1.5">
                                <span className="text-[11px] font-medium text-[var(--um-text-secondary)] block">
                                  {lang === 'de'
                                    ? 'Oder Cover aus dieser Playlist wählen'
                                    : 'Or pick a cover from this playlist'}
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {uniqueTrackCovers.map((cover) => {
                                    const isSelected = activeCover === cover;
                                    return (
                                      <button
                                        key={cover}
                                        type="button"
                                        onClick={() => {
                                          setEditCoverValue(cover);
                                          setEditCoverUrlInput('');
                                          setEditCoverError(null);
                                        }}
                                        className={`w-10 h-10 um-radius-sm overflow-hidden border transition-all ${
                                          isSelected
                                            ? 'border-[var(--um-accent)] ring-2 ring-[var(--um-accent)]/40 scale-105'
                                            : 'border-[var(--um-border)] hover:border-[var(--um-border-strong)] opacity-85 hover:opacity-100'
                                        }`}
                                        title={
                                          lang === 'de'
                                            ? 'Als Playlist-Cover verwenden'
                                            : 'Use as playlist cover'
                                        }
                                      >
                                        <img
                                          src={cover}
                                          alt=""
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}

                          {editCoverError && (
                            <p className="text-[11px] text-rose-400">{editCoverError}</p>
                          )}

                          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProfile(false);
                                setEditCoverError(null);
                              }}
                              className="px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface"
                            >
                              {lang === 'de' ? 'Abbrechen' : 'Cancel'}
                            </button>
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{lang === 'de' ? 'Speichern' : 'Save'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </form>
                  )}
                </div>

                {/* Direct Link Importer for Spotify / SoundCloud / Apple Music / YouTube Music */}
                <form
                  onSubmit={(e) => void handleAddByLink(e)}
                  className="p-3.5 um-radius-sm bg-black/15 dark:bg-black/25 border border-[var(--um-border)] space-y-2.5"
                >
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--um-text-secondary)]">
                    <Link2 className="w-3.5 h-3.5 um-accent-text shrink-0" />
                    <span>
                      {lang === 'de'
                        ? 'Song per Link hinzufügen (Spotify, SoundCloud, Apple Music, YouTube Music, Deezer oder Tidal)'
                        : 'Add song by link (Spotify, SoundCloud, Apple Music, YouTube Music, Deezer, or Tidal)'}
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="url"
                      value={linkInput}
                      onChange={(e) => {
                        setLinkInput(e.target.value);
                        if (linkError) setLinkError(null);
                      }}
                      placeholder="https://open.spotify.com/track/... oder https://soundcloud.com/..."
                      className="flex-1 min-w-0 h-9 px-3 um-radius-sm bg-black/25 dark:bg-black/45 border border-[var(--um-border)] text-xs text-[var(--um-text-primary)] placeholder:text-[var(--um-text-muted)] focus:outline-none focus:border-[var(--um-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={linkLoading || !linkInput.trim()}
                      className="h-9 px-4 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {linkLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>{lang === 'de' ? 'Hinzufügen' : 'Add'}</span>
                    </button>
                  </div>
                  {linkError && (
                    <p role="alert" className="text-xs text-rose-400">
                      {linkError}
                    </p>
                  )}
                  {linkSuccess && (
                    <p className="text-xs um-accent-text">{linkSuccess}</p>
                  )}
                </form>

                {/* Optional platform filter inside playlist */}
                {playlistPlatforms.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPlatformFilter('all')}
                      className={`px-3 py-1 text-xs font-medium um-radius-sm border transition-colors ${
                        platformFilter === 'all'
                          ? 'bg-[var(--um-panel-elevated)] border-[var(--um-border-strong)] text-[var(--um-text-primary)]'
                          : 'border-transparent text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
                      }`}
                    >
                      {lang === 'de' ? 'Alle' : 'All'}
                    </button>
                    {playlistPlatforms.map((pid) => (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setPlatformFilter(pid)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium um-radius-sm border transition-colors ${
                          platformFilter === pid
                            ? 'bg-[var(--um-panel-elevated)] border-[var(--um-border-strong)] text-[var(--um-text-primary)]'
                            : 'border-transparent text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
                        }`}
                      >
                        <PlatformMark platform={pid} size={12} />
                        <span>{PLATFORM_META[pid]?.shortLabel ?? pid}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Playlist Track Rows */}
                {visiblePlaylistTracks.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[var(--um-text-secondary)]">
                    {lang === 'de'
                      ? 'Keine sichtbaren Songs in dieser Playlist. Füge oben einen Link hinzu, klicke in der Suche auf das + Symbol oder aktiviere weitere Dienste unter Connected Platforms.'
                      : t.library.emptyPlaylistTracks}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--um-border)]">
                    {filteredPlaylistTracks.map((track) => {
                      const realIdx = selectedPlaylist.tracks.findIndex(
                        (tr) => tr.id === track.id,
                      );
                      return (
                        <TrackRow
                          key={track.id}
                          track={track}
                          isActive={currentTrackId === track.id}
                          isPlaying={isPlaying}
                          isFavorite={favIds.has(track.id)}
                          playlists={playlists}
                          lang={lang}
                          onPlay={(tr) => onPlayTrack(tr, visiblePlaylistTracks)}
                          onToggleFavorite={onToggleFavorite}
                          onAddToPlaylist={onAddToPlaylist}
                          onCreatePlaylistAndAdd={onCreatePlaylistAndAdd}
                          onAddToQueue={onAddToQueue}
                          onRemoveFromPlaylist={() =>
                            onRemoveFromPlaylist(selectedPlaylist.id, track.id)
                          }
                          onMoveUp={
                            platformFilter === 'all' && realIdx > 0
                              ? () =>
                                  onMoveTrackInPlaylist(
                                    selectedPlaylist.id,
                                    realIdx,
                                    -1,
                                  )
                              : undefined
                          }
                          onMoveDown={
                            platformFilter === 'all' &&
                            realIdx < selectedPlaylist.tracks.length - 1
                              ? () =>
                                  onMoveTrackInPlaylist(
                                    selectedPlaylist.id,
                                    realIdx,
                                    1,
                                  )
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* Recently Played Tab */}
      {tab === 'recent' && (
        <section className="um-glass um-radius p-5 space-y-3">
          {visibleRecentlyPlayed.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--um-text-secondary)]">
              {t.library.emptyRecentlyPlayed}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
                <span className="text-xs text-[var(--um-text-muted)]">
                  {t.library.tracksCount(visibleRecentlyPlayed.length)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClearRecentlyPlayed}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs text-[var(--um-text-secondary)] hover:text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.library.clearHistory}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(visibleRecentTracks[0], visibleRecentTracks)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 um-accent-ring"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{t.library.playAll}</span>
                  </button>
                </div>
              </div>
              <div className="divide-y divide-[var(--um-border)]">
                {visibleRecentlyPlayed.map((entry) => (
                  <div key={`${entry.track.id}-${entry.playedAt}`} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <TrackRow
                        track={entry.track}
                        isActive={currentTrackId === entry.track.id}
                        isPlaying={isPlaying}
                        isFavorite={favIds.has(entry.track.id)}
                        playlists={playlists}
                        lang={lang}
                        onPlay={(tr) => onPlayTrack(tr, visibleRecentTracks)}
                        onToggleFavorite={onToggleFavorite}
                        onAddToPlaylist={onAddToPlaylist}
                        onCreatePlaylistAndAdd={onCreatePlaylistAndAdd}
                        onAddToQueue={onAddToQueue}
                      />
                    </div>
                    <span className="hidden md:inline-block shrink-0 w-24 text-right font-mono-num text-[11px] text-[var(--um-text-muted)] pr-2">
                      {formatPlayedTime(entry.playedAt, lang)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Favorites Tab */}
      {tab === 'favorites' && (
        <section className="um-glass um-radius p-5 space-y-3">
          {visibleFavorites.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--um-text-secondary)]">
              {t.library.emptyFavorites}
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between px-1 pb-1">
                <span className="text-xs text-[var(--um-text-muted)]">
                  {t.library.tracksCount(visibleFavorites.length)}
                </span>
                <button
                  type="button"
                  onClick={() => onPlayTrack(visibleFavorites[0], visibleFavorites)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 um-radius-sm um-accent-bg text-[#090b0f] text-xs font-semibold hover:brightness-110 um-accent-ring"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{t.library.playAll}</span>
                </button>
              </div>
              <div className="divide-y divide-[var(--um-border)]">
                {visibleFavorites.map((track) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    isActive={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isFavorite
                    playlists={playlists}
                    lang={lang}
                    onPlay={(tr) => onPlayTrack(tr, visibleFavorites)}
                    onToggleFavorite={onToggleFavorite}
                    onAddToPlaylist={onAddToPlaylist}
                    onCreatePlaylistAndAdd={onCreatePlaylistAndAdd}
                    onAddToQueue={onAddToQueue}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Saved Searches Tab */}
      {tab === 'saved' && (
        <section className="um-glass um-radius p-5">
          {savedSearches.length === 0 ? (
            <p className="py-12 text-center text-sm text-[var(--um-text-secondary)]">
              {t.library.emptySaved}
            </p>
          ) : (
            <div className="divide-y divide-[var(--um-border)]">
              {savedSearches.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-4 py-3 px-2 um-radius-sm um-hover-surface"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--um-text-primary)] truncate">
                      {entry.query}
                    </div>
                    <div className="text-xs text-[var(--um-text-muted)] flex items-center gap-1.5 mt-0.5">
                      <span>{entry.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        {t.search.resultsCount(entry.resultCount)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {new Date(entry.savedAt).toLocaleDateString(
                          lang === 'de' ? 'de-DE' : 'en-US',
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunSavedSearch(entry.query, entry.type)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-primary)] um-hover-surface whitespace-nowrap"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>{t.library.runSearch}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedSearch(entry.id)}
                      className="p-2 um-radius-sm text-[var(--um-text-muted)] hover:text-rose-400 um-hover-surface"
                      aria-label={t.library.delete}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
