import { RotateCcw, SlidersHorizontal, Volume2, Zap } from 'lucide-react';
import type { AudioSettings, Language } from '../types';
import {
  AUDIO_QUALITY_OPTIONS,
  EQ_LABELS,
  EQ_PRESETS,
  FLAT_EQ_BANDS,
  normalizeEqBands,
} from '../lib/audioEngine';

interface EqualizerTabProps {
  lang: Language;
  audio: AudioSettings;
  onAudioChange: (patch: Partial<AudioSettings>) => void;
}

export function EqualizerTab({ lang, audio, onAudioChange }: EqualizerTabProps) {
  const eqEnabled = Boolean(audio.eqEnabled);
  const bands = normalizeEqBands(audio.eqBands);
  const activePreset = audio.eqPreset || 'flat';
  const quality = audio.audioQuality || 'high';

  const handleBandChange = (index: number, dbValue: number) => {
    const next = [...bands];
    next[index] = Math.max(-12, Math.min(12, dbValue));
    onAudioChange({
      eqEnabled: true,
      eqPreset: 'custom',
      eqBands: next,
    });
  };

  const handlePresetSelect = (presetId: string) => {
    const preset = EQ_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onAudioChange({
      eqEnabled: presetId !== 'flat' ? true : eqEnabled,
      eqPreset: presetId,
      eqBands: [...preset.bands],
    });
  };

  const handleReset = () => {
    onAudioChange({
      eqPreset: 'flat',
      eqBands: [...FLAT_EQ_BANDS],
    });
  };

  return (
    <div className="space-y-6">
      {/* Boost+ Pure Loudness Mode (NO extra bass) */}
      <section className="um-glass um-radius p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--um-text-primary)]">
              <Zap
                className={`w-4 h-4 shrink-0 ${
                  audio.boostPlus ? 'um-accent-text' : 'text-[var(--um-text-muted)]'
                }`}
              />
              <span>Boost+</span>
              <span className="text-[11px] font-medium px-2 py-0.5 um-radius-sm border border-[var(--um-border)] text-[var(--um-text-muted)]">
                {lang === 'de' ? 'Nur Lautstärke · Kein Extra-Bass' : 'Volume only · No extra bass'}
              </span>
            </div>
            <p className="text-xs text-[var(--um-text-secondary)] leading-relaxed max-w-2xl">
              {lang === 'de'
                ? 'Erhöht ausschließlich die reine Gesamtlautstärke mit integriertem Übersteuerungs-Schutz (Limiter) – ohne zusätzliche Bass-Anhebung.'
                : 'Boosts pure overall loudness only with a built-in safety limiter – without adding extra bass.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(audio.boostPlus)}
            onClick={() => onAudioChange({ boostPlus: !audio.boostPlus })}
            className={`px-4 py-2 um-radius-sm text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 um-accent-ring ${
              audio.boostPlus
                ? 'um-accent-bg text-[#090b0f] border-transparent'
                : 'border-[var(--um-border-strong)] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
            }`}
          >
            {audio.boostPlus
              ? lang === 'de'
                ? 'Boost+ Aktiv'
                : 'Boost+ On'
              : lang === 'de'
                ? 'Aus'
                : 'Off'}
          </button>
        </div>

        {/* Clean Master Volume slider right alongside Boost+ */}
        <div className="space-y-2 pt-3 border-t border-[var(--um-border)]">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-[var(--um-text-secondary)]">
              <Volume2 className="w-3.5 h-3.5 um-accent-text" />
              <span>{lang === 'de' ? 'Grundlautstärke' : 'Master Volume'}</span>
            </span>
            <span className="font-mono-num text-[var(--um-text-primary)]">
              {Math.round(audio.volume * 100)} %
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={audio.volume}
            onChange={(e) => onAudioChange({ volume: Number(e.target.value), muted: false })}
            className="um-slider w-full"
          />
        </div>
      </section>

      {/* 10-Band Graphic Equalizer */}
      <section className="um-glass um-radius p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 um-accent-text shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
                {lang === 'de' ? '10-Band Equalizer' : '10-Band Equalizer'}
              </h2>
              <p className="text-xs text-[var(--um-text-muted)]">
                {lang === 'de'
                  ? 'Wirkt direkt auf Hörproben & SoundCloud-Streams (bei externen Playern wie Spotify/YouTube greift deren Player-Lautstärke).'
                  : 'Applies directly to previews & SoundCloud streams (external players like Spotify/YouTube use their own audio pipeline).'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 um-radius-sm border border-[var(--um-border)] text-xs font-medium text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface um-accent-ring"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{lang === 'de' ? 'Zurücksetzen' : 'Reset'}</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={eqEnabled}
              onClick={() => onAudioChange({ eqEnabled: !eqEnabled })}
              className={`px-3.5 py-1.5 um-radius-sm text-xs font-semibold border transition-colors whitespace-nowrap um-accent-ring ${
                eqEnabled
                  ? 'um-accent-bg text-[#090b0f] border-transparent'
                  : 'border-[var(--um-border-strong)] text-[var(--um-text-muted)] hover:text-[var(--um-text-primary)]'
              }`}
            >
              {eqEnabled
                ? lang === 'de'
                  ? 'EQ Aktiv'
                  : 'EQ On'
                : lang === 'de'
                  ? 'Aus'
                  : 'Off'}
            </button>
          </div>
        </div>

        {/* Preset chips */}
        <div className="flex flex-wrap gap-2">
          {EQ_PRESETS.map((preset) => {
            const isSelected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetSelect(preset.id)}
                className={`px-3 py-1.5 um-radius-sm text-xs font-medium border transition-colors whitespace-nowrap um-accent-ring ${
                  isSelected
                    ? 'border-[var(--um-accent)] bg-[var(--um-panel-elevated)] text-[var(--um-text-primary)]'
                    : 'border-[var(--um-border)] text-[var(--um-text-secondary)] hover:text-[var(--um-text-primary)] um-hover-surface'
                }`}
              >
                {lang === 'de' ? preset.labelDe : preset.labelEn}
              </button>
            );
          })}
          {activePreset === 'custom' && (
            <span className="px-3 py-1.5 um-radius-sm text-xs font-medium border border-[var(--um-accent)] bg-[var(--um-panel-elevated)] um-accent-text">
              {lang === 'de' ? 'Benutzerdefiniert' : 'Custom'}
            </span>
          )}
        </div>

        {/* 10 vertical band sliders */}
        <div
          className={`grid grid-cols-5 sm:grid-cols-10 gap-3 pt-2 transition-opacity ${
            eqEnabled ? 'opacity-100' : 'opacity-55'
          }`}
        >
          {EQ_LABELS.map((label, idx) => {
            const val = bands[idx] ?? 0;
            return (
              <div
                key={label}
                className="flex flex-col items-center gap-2 py-3 px-1 um-radius-sm bg-black/15 dark:bg-white/[0.03] border border-[var(--um-border)]"
              >
                <span className="font-mono-num text-[11px] font-medium text-[var(--um-text-primary)]">
                  {val > 0 ? `+${val}` : `${val}`}
                </span>
                <div className="h-36 flex items-center justify-center">
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    aria-label={`${label} Hz`}
                    onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                    className="um-slider w-32 -rotate-90 origin-center"
                  />
                </div>
                <span className="font-mono-num text-[10px] text-[var(--um-text-muted)]">
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Streaming Audio Quality */}
      <section className="um-glass um-radius p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-[var(--um-text-primary)]">
            {lang === 'de' ? 'Audio-Qualität' : 'Audio Quality'}
          </h2>
          <p className="text-xs text-[var(--um-text-muted)]">
            {lang === 'de'
              ? 'Bevorzugte Wiedergabequalität. Tatsächliche Bitrate hängt von der jeweiligen Quelle ab (z. B. Spotify-Abo / Apple-Hörprobe).'
              : 'Preferred streaming quality. Actual bitrate depends on the source platform (e.g. Spotify plan / Apple preview).'}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {AUDIO_QUALITY_OPTIONS.map((opt) => {
            const active = quality === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onAudioChange({ audioQuality: opt.id })}
                className={`p-3.5 um-radius-sm border text-left transition-colors um-accent-ring flex flex-col gap-1 ${
                  active
                    ? 'border-[var(--um-accent)] bg-[var(--um-panel-elevated)]'
                    : 'border-[var(--um-border)] bg-black/15 dark:bg-white/[0.03] hover:border-[var(--um-border-strong)]'
                }`}
              >
                <span className="text-xs font-semibold text-[var(--um-text-primary)]">
                  {lang === 'de' ? opt.labelDe : opt.labelEn}
                </span>
                <span className="font-mono-num text-[11px] font-medium um-accent-text">
                  {opt.bitrateLabel}
                </span>
                <span className="text-[10px] text-[var(--um-text-muted)] leading-snug">
                  {lang === 'de' ? opt.dataNoteDe : opt.dataNoteEn}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
