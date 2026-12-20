import type { AudioQuality } from '../types';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

export const FLAT_EQ_BANDS: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export interface EqPreset {
  id: string;
  labelDe: string;
  labelEn: string;
  bands: number[];
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', labelDe: 'Linear (Flat)', labelEn: 'Flat', bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', labelDe: 'Bass Boost', labelEn: 'Bass Boost', bands: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  { id: 'treble', labelDe: 'Höhen-Boost', labelEn: 'Treble Boost', bands: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
  { id: 'vocal', labelDe: 'Stimme / Vocal', labelEn: 'Vocal', bands: [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1] },
  { id: 'electronic', labelDe: 'Electronic', labelEn: 'Electronic', bands: [5, 4, 1, 0, -2, 0, 2, 4, 4, 5] },
  { id: 'hiphop', labelDe: 'Hip-Hop', labelEn: 'Hip-Hop', bands: [6, 5, 2, 0, -1, -1, 1, 2, 3, 3] },
  { id: 'rock', labelDe: 'Rock', labelEn: 'Rock', bands: [4, 3, 1, -1, -1, 1, 3, 4, 4, 3] },
  { id: 'acoustic', labelDe: 'Akustisch', labelEn: 'Acoustic', bands: [2, 2, 1, 0, 1, 2, 2, 3, 2, 1] },
  { id: 'late_night', labelDe: 'Late Night', labelEn: 'Late Night', bands: [-3, -2, 0, 1, 2, 2, 1, 0, -2, -3] },
];

export interface AudioQualityOption {
  id: AudioQuality;
  labelDe: string;
  labelEn: string;
  bitrateLabel: string;
  dataNoteDe: string;
  dataNoteEn: string;
}

export const AUDIO_QUALITY_OPTIONS: AudioQualityOption[] = [
  {
    id: 'low',
    labelDe: 'Low',
    labelEn: 'Low',
    bitrateLabel: '24 kbps',
    dataNoteDe: 'Sehr geringer Datenverbrauch (~11 MB/Std.)',
    dataNoteEn: 'Lowest data usage (~11 MB/hour)',
  },
  {
    id: 'normal',
    labelDe: 'Normal',
    labelEn: 'Normal',
    bitrateLabel: '96 kbps',
    dataNoteDe: 'Ausgewogen für unterwegs (~43 MB/Std.)',
    dataNoteEn: 'Balanced mobile streaming (~43 MB/hour)',
  },
  {
    id: 'high',
    labelDe: 'High',
    labelEn: 'High',
    bitrateLabel: '160 kbps',
    dataNoteDe: 'Klare Standardqualität (~72 MB/Std.)',
    dataNoteEn: 'Clear standard quality (~72 MB/hour)',
  },
  {
    id: 'very_high',
    labelDe: 'Very high',
    labelEn: 'Very high',
    bitrateLabel: '320 kbps',
    dataNoteDe: 'Hohe Detailtreue (~144 MB/Std.)',
    dataNoteEn: 'Rich detail (~144 MB/hour)',
  },
  {
    id: 'lossless',
    labelDe: 'Lossless',
    labelEn: 'Lossless',
    bitrateLabel: 'up to 1 GB/hour',
    dataNoteDe: 'Verlustfrei bis zu 1 GB/Std. (sofern Quelle unterstützt)',
    dataNoteEn: 'Lossless up to 1 GB/hour (where supported by source)',
  },
];

export function normalizeEqBands(bands?: number[]): number[] {
  const result = [...FLAT_EQ_BANDS];
  if (!Array.isArray(bands)) return result;
  for (let i = 0; i < 10; i += 1) {
    const val = bands[i];
    if (typeof val === 'number' && Number.isFinite(val)) {
      result[i] = Math.max(-12, Math.min(12, Math.round(val * 2) / 2));
    }
  }
  return result;
}

// Pure loudness multiplier for Boost+ (NO bass boost — strictly clean volume gain + limiter)
export const BOOST_OFF_GAIN = 0.65;
export const BOOST_ON_WEB_AUDIO_GAIN = 1.75;

/**
 * Clean Web Audio API chain for HTML5 <audio> playback:
 *   MediaElementAudioSource -> 10x BiquadFilterNode -> Boost GainNode (loudness only) -> Limiter -> Destination
 */
export class UmAudioEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private boostGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private attachedEl: HTMLAudioElement | null = null;
  private active = false;

  attach(audioEl: HTMLAudioElement): boolean {
    if (this.attachedEl === audioEl && this.ctx) {
      return this.active;
    }
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audioEl);
      const filters: BiquadFilterNode[] = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        if (idx === 0) {
          filter.type = 'lowshelf';
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        filter.frequency.value = freq;
        filter.gain.value = 0;
        return filter;
      });

      const boostGain = ctx.createGain();
      boostGain.gain.value = 1;

      // Safety brickwall-style limiter so Boost+ loudness stays clean without clipping
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.12;

      source.connect(filters[0]);
      for (let i = 0; i < filters.length - 1; i += 1) {
        filters[i].connect(filters[i + 1]);
      }
      filters[filters.length - 1].connect(boostGain);
      boostGain.connect(limiter);
      limiter.connect(ctx.destination);

      this.ctx = ctx;
      this.source = source;
      this.filters = filters;
      this.boostGain = boostGain;
      this.limiter = limiter;
      this.attachedEl = audioEl;
      this.active = true;
      return true;
    } catch {
      this.active = false;
      return false;
    }
  }

  get isActive(): boolean {
    return this.active && Boolean(this.ctx);
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay resume rejection
      });
    }
  }

  update(options: { eqEnabled: boolean; bands: number[]; boostPlus: boolean }): void {
    if (!this.ctx || !this.boostGain || this.filters.length !== 10) return;
    const now = this.ctx.currentTime;
    const normalized = normalizeEqBands(options.bands);
    for (let i = 0; i < 10; i += 1) {
      const targetGain = options.eqEnabled ? normalized[i] : 0;
      this.filters[i].gain.setTargetAtTime(targetGain, now, 0.02);
    }
    // Pure loudness boost ONLY — zero bass shelf/filter adjustment
    const targetBoost = options.boostPlus ? BOOST_ON_WEB_AUDIO_GAIN : 1;
    this.boostGain.gain.setTargetAtTime(targetBoost, now, 0.025);
  }

  dispose(): void {
    try {
      this.source?.disconnect();
      this.filters.forEach((f) => f.disconnect());
      this.boostGain?.disconnect();
      this.limiter?.disconnect();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
    this.ctx = null;
    this.source = null;
    this.filters = [];
    this.boostGain = null;
    this.limiter = null;
    this.attachedEl = null;
    this.active = false;
  }
}
