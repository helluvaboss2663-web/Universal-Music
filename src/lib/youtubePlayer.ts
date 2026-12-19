// Official YouTube IFrame Player API controller for in-app audio & optional Music Video playback.

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTApiNamespace {
  Player: new (
    el: HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTApiNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTApiNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTApiNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTApiNamespace>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API konnte nicht initialisiert werden.'));
      }
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API konnte nicht geladen werden.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export function extractYouTubeVideoId(
  externalUrl?: string | null,
  id?: string | null,
): string | null {
  if (id) {
    const m = id.match(/^ytm-(?:link-)?([a-zA-Z0-9_-]{6,})$/);
    if (m?.[1]) return m[1];
  }
  if (externalUrl) {
    try {
      const parsed = new URL(externalUrl);
      const v = parsed.searchParams.get('v');
      if (v) return v;
      if (parsed.hostname.includes('youtu.be')) {
        const slug = parsed.pathname.replace(/^\/+/, '').split('/')[0];
        if (slug) return slug;
      }
      const pathMatch = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]+)/);
      if (pathMatch?.[1]) return pathMatch[1];
    } catch {
      // Invalid URL ignored
    }
  }
  return null;
}

export interface YouTubePlayerCallbacks {
  onState: (state: {
    isPlaying: boolean;
    buffering: boolean;
    ended: boolean;
    currentTimeSec: number;
    durationSec: number;
  }) => void;
  onError: (errorCode: number) => void;
}

export class YouTubePlayerController {
  private host: HTMLElement;
  private callbacks: YouTubePlayerCallbacks;
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private pendingVideoId: string | null = null;
  private pendingVolume = 72;
  private pendingMuted = false;
  private initPromise: Promise<boolean> | null = null;
  private destroyed = false;

  constructor(host: HTMLElement, callbacks: YouTubePlayerCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
  }

  private async ensurePlayer(initialVideoId: string): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.player && this.ready) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (this.destroyed) return false;

        this.host.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.style.width = '100%';
        mountNode.style.height = '100%';
        this.host.appendChild(mountNode);

        return await new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            resolve(ok);
          };

          const player = new YT.Player(mountNode, {
            width: '100%',
            height: '100%',
            videoId: initialVideoId,
            playerVars: {
              autoplay: 1,
              controls: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              iv_load_policy: 3,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: () => {
                if (this.destroyed) {
                  finish(false);
                  return;
                }
                this.ready = true;
                this.applyAudioSettings();
                if (this.pendingVideoId && this.pendingVideoId !== initialVideoId) {
                  player.loadVideoById(this.pendingVideoId);
                } else {
                  player.playVideo();
                }
                finish(true);
              },
              onStateChange: (event) => {
                if (this.destroyed) return;
                const code = event.data;
                // 0=ENDED, 1=PLAYING, 2=PAUSED, 3=BUFFERING
                const currentTimeSec = safeNumber(player.getCurrentTime?.());
                const durationSec = safeNumber(player.getDuration?.());
                this.callbacks.onState({
                  isPlaying: code === 1,
                  buffering: code === 3,
                  ended: code === 0,
                  currentTimeSec,
                  durationSec,
                });
              },
              onError: (event) => {
                if (this.destroyed) return;
                this.callbacks.onError(event.data);
                finish(false);
              },
            },
          });

          this.player = player;
          window.setTimeout(() => finish(this.ready), 8000);
        });
      } catch {
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  private applyAudioSettings(): void {
    if (!this.player || !this.ready) return;
    try {
      this.player.setVolume(Math.max(0, Math.min(100, Math.round(this.pendingVolume))));
      if (this.pendingMuted) {
        this.player.mute();
      } else {
        this.player.unMute();
      }
    } catch {
      // Ignore transient YT API error
    }
  }

  async loadAndPlay(videoId: string, volume01: number, muted: boolean): Promise<boolean> {
    this.pendingVideoId = videoId;
    this.pendingVolume = volume01 * 100;
    this.pendingMuted = muted;

    if (!this.player || !this.ready) {
      return this.ensurePlayer(videoId);
    }

    try {
      this.applyAudioSettings();
      this.player.loadVideoById(videoId);
      return true;
    } catch {
      return false;
    }
  }

  play(): void {
    try {
      this.player?.playVideo();
    } catch {
      // Ignore
    }
  }

  pause(): void {
    try {
      this.player?.pauseVideo();
    } catch {
      // Ignore
    }
  }

  stop(): void {
    try {
      this.player?.stopVideo();
    } catch {
      // Ignore
    }
  }

  seekTo(seconds: number): void {
    try {
      this.player?.seekTo(Math.max(0, seconds), true);
    } catch {
      // Ignore
    }
  }

  setAudio(volume01: number, muted: boolean): void {
    this.pendingVolume = volume01 * 100;
    this.pendingMuted = muted;
    this.applyAudioSettings();
  }

  getTimeInfo(): { currentTimeSec: number; durationSec: number } {
    if (!this.player || !this.ready) {
      return { currentTimeSec: 0, durationSec: 0 };
    }
    return {
      currentTimeSec: safeNumber(this.player.getCurrentTime?.()),
      durationSec: safeNumber(this.player.getDuration?.()),
    };
  }

  destroy(): void {
    this.destroyed = true;
    try {
      this.player?.destroy();
    } catch {
      // Ignore
    }
    this.player = null;
    this.ready = false;
  }
}

function safeNumber(val: unknown): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : 0;
}
