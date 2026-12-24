// Music levels for sound-reactive motion graphics: how loud each frequency band is
// at each moment, measured once and stored on the graphic as a short string.
// The template sandbox has no audio access, and re-analysing the song for every
// rendered frame would be slow, so the graphic only looks its levels up.
// Pure DSP, node testable; decoding stays with the caller.
import { fft } from './beats';

export const MUSIC_LEVEL_BANDS = 24;
/** Key under which a motion graphic's props carry the encoded levels. */
export const MUSIC_LEVELS_PROP = 'musicLevels';

/** One character per level, quietest first. Templates decode with the same alphabet. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const FFT_SIZE = 2048;
const LOW_HZ = 45;
const HIGH_HZ = 12_000;
const MAX_RATE = 30;
/** Long graphics get fewer levels per second instead of an ever larger project file. */
const MAX_ENCODED_CHARS = 240_000;
/** A band this far below the loudest band is left low instead of being scaled up to full height. */
const MAX_BAND_BOOST_DB = 45;
const MIN_RANGE_DB = 15;
const MAX_RANGE_DB = 36;
/** Bars jump up at once but fall no faster than this, in full heights per second. */
const FALL_PER_SECOND = 4;
const SILENCE_POWER = 1e-10;

/** What one clip is playing at a moment: a source position and its volume. */
export interface MusicSource {
  samples: Float32Array;
  sampleRate: number;
  /** Null when the clip is not playing at `seconds` (time in the graphic). */
  at: (seconds: number) => { sourceSeconds: number; gain: number } | null;
}

export interface MusicLevels {
  bands: number;
  rate: number;
  /** One row of 0..1 band levels per step, bass first. */
  frames: Float32Array[];
}

/** Steps per second used for a graphic of this length. */
export function musicLevelRate(durationSeconds: number): number {
  const affordable = Math.floor(MAX_ENCODED_CHARS / MUSIC_LEVEL_BANDS / Math.max(1, durationSeconds));
  return Math.max(1, Math.min(MAX_RATE, affordable));
}

const HANN = Float64Array.from({ length: FFT_SIZE }, (_, i) =>
  0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1))));

/** Add one source's band powers, taken from the window centred on `sourceSeconds`. */
function addBandPowers(out: Float64Array, source: MusicSource, sourceSeconds: number, gain: number): void {
  const { samples, sampleRate } = source;
  const from = Math.round(sourceSeconds * sampleRate) - FFT_SIZE / 2;
  if (from + FFT_SIZE <= 0 || from >= samples.length) return;
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) re[i] = (samples[from + i] ?? 0) * HANN[i]! * gain;
  fft(re, im);
  const power = (bin: number) => (re[bin]! ** 2 + im[bin]! ** 2) / FFT_SIZE ** 2;
  const binHz = sampleRate / FFT_SIZE;
  const top = Math.min(HIGH_HZ, sampleRate / 2 - binHz);
  const ratio = (top / LOW_HZ) ** (1 / out.length);
  for (let band = 0; band < out.length; band++) {
    const lowBin = (LOW_HZ * ratio ** band) / binHz;
    const width = lowBin * (ratio - 1);
    // Bass bands are narrower than one FFT bin, so read between bins.
    const steps = Math.max(1, Math.ceil(width));
    let sum = 0;
    for (let step = 0; step < steps; step++) {
      const position = lowBin + (width * (step + 0.5)) / steps;
      const bin = Math.floor(position);
      const fraction = position - bin;
      sum += power(bin) * (1 - fraction) + power(bin + 1) * fraction;
    }
    out[band] += sum / steps;
  }
}

function percentile(sorted: readonly number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!;
}

/** Measure every band across the graphic. Null when nothing audible plays under it. */
export function measureMusicLevels(
  sources: readonly MusicSource[],
  durationSeconds: number,
  rate = musicLevelRate(durationSeconds),
): MusicLevels | null {
  const bands = MUSIC_LEVEL_BANDS;
  const count = Math.max(1, Math.ceil(durationSeconds * rate));
  const decibels: Float64Array[] = [];
  for (let step = 0; step < count; step++) {
    const powers = new Float64Array(bands);
    for (const source of sources) {
      const playing = source.at(step / rate);
      if (playing && playing.gain > 0) addBandPowers(powers, source, playing.sourceSeconds, playing.gain);
    }
    decibels.push(powers.map((value) => (value > SILENCE_POWER ? 10 * Math.log10(value) : -Infinity)));
  }

  // Treble always carries far less energy than bass, so each band is scaled to its
  // own usual range. That is what lets every bar use its full height.
  const ranges = Array.from({ length: bands }, (_, band) => {
    const heard = decibels.map((row) => row[band]!).filter(Number.isFinite).sort((a, b) => a - b);
    return heard.length ? { quiet: percentile(heard, 0.15), loud: percentile(heard, 0.97) } : null;
  });
  const loudest = Math.max(...ranges.map((range) => range?.loud ?? -Infinity));
  if (!Number.isFinite(loudest)) return null;

  const fall = FALL_PER_SECOND / rate;
  const previous = new Float32Array(bands);
  const frames = decibels.map((row) => {
    const levels = new Float32Array(bands);
    for (let band = 0; band < bands; band++) {
      const range = ranges[band];
      let level = 0;
      if (range) {
        const loud = Math.max(range.loud, loudest - MAX_BAND_BOOST_DB);
        const span = Math.min(MAX_RANGE_DB, Math.max(MIN_RANGE_DB, loud - range.quiet));
        level = Math.max(0, Math.min(1, 1 + (row[band]! - loud) / span));
      }
      levels[band] = Math.max(level, previous[band]! - fall);
      previous[band] = levels[band]!;
    }
    return levels;
  });
  return { bands, rate, frames };
}

/** `v1:<bands>:<levels per second>:<one character per level, step by step>` */
export function encodeMusicLevels({ bands, rate, frames }: MusicLevels): string {
  const top = ALPHABET.length - 1;
  return `v1:${bands}:${rate}:${frames.map((row) =>
    Array.from(row, (level) => ALPHABET[Math.round(level * top)]).join('')).join('')}`;
}

/**
 * Props as shown to the agent. The encoded levels run to tens of thousands of
 * characters that mean nothing to a model, so they are named instead of listed.
 */
export function propsWithoutMusicLevels<T extends Record<string, unknown> | undefined>(props: T): T {
  const levels = props?.[MUSIC_LEVELS_PROP];
  if (typeof levels !== 'string' || !levels.startsWith('v1:')) return props;
  return { ...props, [MUSIC_LEVELS_PROP]: `(measured music levels, ${levels.length} characters; set by sync_graphic_to_music)` };
}
