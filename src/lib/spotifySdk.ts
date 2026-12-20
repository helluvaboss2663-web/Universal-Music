// Clean wrapper around the official Spotify Web Playback SDK.
// Streams full-length tracks directly inside Universal Music when the user is
// signed in with a Spotify Premium account (no iframe/embed popup).

interface SpotifyPlayerState {
  paused: boolean;
  position: number;
  duration: number;
  track_window?: {
    current_track?: {
      id?: string;
      name?: string;
    };
    previous_tracks?: Array<{
      id?: string;
      name?: string;
    }>;
  };
}

interface SpotifyPlayerInstance {
  addListener: (event: string, cb: (payload: unknown) => void) => void;
  connect: () => Promise<boolean>;
  disconnect: () => void;
  getCurrentState?: () => Promise<SpotifyPlayerState | null>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (options: {
        name: string;
        volume?: number;
        getOAuthToken: (cb: (token: string) => void) => void;
      }) => SpotifyPlayerInstance;
    };
  }
}

export interface SdkStateUpdate {
  ready: boolean;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  ended?: boolean;
  error?: string | null;
}

let sdkScriptPromise: Promise<void> | null = null;

function loadSpotifySdkScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.Spotify?.Player) return Promise.resolve();
  if (sdkScriptPromise) return sdkScriptPromise;

  sdkScriptPromise = new Promise<void>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    script.onerror = () => {
      sdkScriptPromise = null;
      reject(new Error('Spotify Web Playback SDK konnte nicht geladen werden.'));
    };
    document.head.appendChild(script);
  });

  return sdkScriptPromise;
}

export function extractSpotifyTrackUri(externalUrl: string, id: string): string | null {
  const fromId = id.match(/^spotify-track-([a-zA-Z0-9]+)$/);
  if (fromId) return `spotify:track:${fromId[1]}`;
  try {
    const parsed = new URL(externalUrl);
    if (parsed.hostname === 'open.spotify.com') {
      const m = parsed.pathname.match(/\/track\/([a-zA-Z0-9]+)/);
      if (m) return `spotify:track:${m[1]}`;
    }
  } catch {
    // Invalid URL ignored
  }
  return null;
}

async function fetchSdkToken(): Promise<string | null> {
  try {
    const resp = await fetch('/api/auth/spotify/sdk-token', {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { accessToken?: string };
    return data.accessToken ?? null;
  } catch {
    return null;
  }
}

export class SpotifySdkController {
  private player: SpotifyPlayerInstance | null = null;
  private deviceId: string | null = null;
  private ready = false;
  private onUpdate: (update: SdkStateUpdate) => void;
  private lastTrackId: string | null = null;
  private lastPositionMs = 0;
  private lastDurationMs = 0;
  private lastWasPlaying = false;
  private lastEndedAt = 0;

  constructor(onUpdate: (update: SdkStateUpdate) => void) {
    this.onUpdate = onUpdate;
  }

  get isReady(): boolean {
    return this.ready && Boolean(this.deviceId);
  }

  async init(initialVolume = 0.72): Promise<boolean> {
    if (this.player && this.isReady) return true;
    const initialToken = await fetchSdkToken();
    if (!initialToken) return false;

    try {
      await loadSpotifySdkScript();
    } catch {
      return false;
    }

    if (!window.Spotify?.Player) return false;

    return new Promise<boolean>((resolve) => {
      const player = new window.Spotify!.Player({
        name: 'Universal Music',
        volume: initialVolume,
        getOAuthToken: (cb) => {
          void fetchSdkToken().then((token) => {
            if (token) cb(token);
          });
        },
      });

      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };

      player.addListener('ready', (payload) => {
        const device_id = (payload as { device_id?: string })?.device_id;
        this.deviceId = device_id ?? null;
        this.ready = Boolean(device_id);
        this.onUpdate({
          ready: this.ready,
          isPlaying: false,
          positionMs: 0,
          durationMs: 0,
          error: null,
        });
        done(this.ready);
      });

      player.addListener('not_ready', () => {
        this.ready = false;
        this.onUpdate({ ready: false, isPlaying: false, positionMs: 0, durationMs: 0 });
      });

      player.addListener('player_state_changed', (payload) => {
        const state = payload as SpotifyPlayerState | null;
        if (!state) return;
        const currentId = state.track_window?.current_track?.id ?? null;
        const prevIds = (state.track_window?.previous_tracks ?? []).map((t) => t.id);
        const pos = state.position ?? 0;
        const dur = state.duration ?? 0;
        const isPlaying = !state.paused;

        // Detect natural end of track in Spotify Web Playback SDK:
        // SDK emits paused=true & position=0 (with previous track matching our lastTrackId or position reaching near end)
        const now = Date.now();
        const reachedEnd =
          this.lastWasPlaying &&
          state.paused &&
          pos === 0 &&
          this.lastDurationMs > 0 &&
          (this.lastPositionMs >= Math.max(0, this.lastDurationMs - 2500) ||
            (this.lastTrackId !== null && prevIds.includes(this.lastTrackId)));

        const ended = reachedEnd && now - this.lastEndedAt > 1200;
        if (ended) {
          this.lastEndedAt = now;
        }

        if (currentId !== this.lastTrackId) {
          this.lastTrackId = currentId;
        }
        this.lastPositionMs = pos;
        if (dur > 0) this.lastDurationMs = dur;
        this.lastWasPlaying = isPlaying;

        this.onUpdate({
          ready: this.ready,
          isPlaying,
          positionMs: pos,
          durationMs: dur,
          ended,
        });
      });

      player.addListener('account_error', () => {
        this.ready = false;
        this.onUpdate({
          ready: false,
          isPlaying: false,
          positionMs: 0,
          durationMs: 0,
          error: 'Für Vollstreams direkt in der App wird Spotify Premium benötigt.',
        });
        done(false);
      });

      player.addListener('authentication_error', () => {
        this.ready = false;
        done(false);
      });

      player.addListener('initialization_error', () => {
        this.ready = false;
        done(false);
      });

      this.player = player;
      void player.connect().then((ok) => {
        if (!ok) done(false);
      });

      window.setTimeout(() => done(this.isReady), 6000);
    });
  }

  async playUri(uri: string): Promise<boolean> {
    if (!this.deviceId) return false;
    const token = await fetchSdkToken();
    if (!token) return false;
    try {
      const resp = await fetch(
        `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.deviceId)}`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ uris: [uri] }),
        },
      );
      return resp.ok || resp.status === 204;
    } catch {
      return false;
    }
  }

  async pause(): Promise<void> {
    try {
      await this.player?.pause();
    } catch {
      // Ignore
    }
  }

  async resume(): Promise<void> {
    try {
      await this.player?.resume();
    } catch {
      // Ignore
    }
  }

  async seek(positionMs: number): Promise<void> {
    try {
      await this.player?.seek(Math.max(0, Math.round(positionMs)));
    } catch {
      // Ignore
    }
  }

  async setVolume(volume: number): Promise<void> {
    try {
      await this.player?.setVolume(Math.max(0, Math.min(1, volume)));
    } catch {
      // Ignore
    }
  }

  async getPosition(): Promise<{ positionMs: number; durationMs: number; isPlaying: boolean } | null> {
    try {
      if (!this.player?.getCurrentState) return null;
      const state = await this.player.getCurrentState();
      if (!state) return null;
      return {
        positionMs: state.position ?? 0,
        durationMs: state.duration ?? 0,
        isPlaying: !state.paused,
      };
    } catch {
      return null;
    }
  }

  disconnect(): void {
    try {
      this.player?.disconnect();
    } catch {
      // Ignore
    }
    this.player = null;
    this.deviceId = null;
    this.ready = false;
  }
}
