// Measurements behind the scan_footage agent tool: which stretches of a phone clip
// are sharp, lively, steady and loud. Pure functions, shared by the server route that
// decodes the media and the tool that ranks the results.
//
// These numbers narrow down where to look. They cannot tell a funny moment from a dull
// one; that stays with whoever looks at the frames.

/** Frame samples per second. Enough to catch a jump, cheap enough for a whole folder. */
export const SCAN_FPS = 6;
/** Longer clips are sampled more thinly instead of taking ever longer. */
export const SCAN_MAX_SAMPLES = 5400;
/** Long edge of the frames that are measured. */
export const SCAN_EDGE = 480;

const GRID_LONG_EDGE = 48;
const MAX_SHIFT = 5;
/** Grid difference that only a cut, not movement, produces. */
const CUT_DIFFERENCE = 45;

export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface FrameSample {
  /** Seconds from the start of the media. */
  t: number;
  /** 0 (hopelessly blurred) to 100 (crisp). */
  sharp: number;
  /** Average brightness, 0..255. */
  luma: number;
  /** Movement left over after the camera's own movement is taken out, 0..255. */
  action: number;
  /** Camera movement since the previous sample, in percent of the long edge. */
  shiftX: number;
  shiftY: number;
  cut: boolean;
  /** 64-bit difference hash as 16 hex digits, for spotting near-identical pictures. */
  hash: string;
}

export type MomentFlag = 'blurry' | 'dark' | 'overexposed' | 'shaky' | 'still';

export interface Moment {
  startSeconds: number;
  endSeconds: number;
  /** Source time of the strongest movement, which is what should land on a beat. */
  peakSeconds: number;
  /** All 0..100. */
  sharp: number;
  action: number;
  steady: number;
  light: number;
  /** How far the loudest instant rises above this clip's usual level; 0 when silent. */
  sound: number;
  hash: string;
  flags: MomentFlag[];
}

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const percent = (value: number): number => Math.round(clamp(value, 0, 1) * 100);
const mean = (values: readonly number[]): number =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/**
 * Perceptual blur (Crete et al., 2007): blur the picture again and see how much detail
 * is lost. A crisp picture loses a lot, an already blurred one hardly changes. Unlike
 * plain edge strength, it does not mistake a simple scene for a soft one. The worse of
 * the two directions counts, so sideways motion blur is caught.
 * Returns 0 (crisp) to 1 (blurred).
 */
export function blurAmount({ width, height, data }: GrayImage): number {
  const radius = 5;
  const direction = (lines: number, length: number, lineStep: number, step: number): number => {
    let detail = 0;
    let lost = 0;
    for (let line = 0; line < lines; line++) {
      const at = (i: number): number => data[line * lineStep + clamp(i, 0, length - 1) * step]!;
      for (let i = 1; i < length; i++) {
        const before = Math.abs(at(i) - at(i - 1));
        // Two neighbouring averages differ only by the pixel that enters and the one that leaves.
        const after = Math.abs(at(i + radius) - at(i - radius - 1)) / (2 * radius + 1);
        detail += before;
        lost += Math.max(0, before - after);
      }
    }
    return detail > 0 ? 1 - lost / detail : 1;
  };
  return Math.max(direction(height, width, width, 1), direction(width, height, 1, width));
}

function shrink({ width, height, data }: GrayImage, columns: number, rows: number): Float32Array {
  const out = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const y0 = Math.floor((row * height) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * height) / rows));
    for (let column = 0; column < columns; column++) {
      const x0 = Math.floor((column * width) / columns);
      const x1 = Math.max(x0 + 1, Math.floor(((column + 1) * width) / columns));
      let sum = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += data[y * width + x]!;
      out[row * columns + column] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/** Difference hash: is each spot brighter than the one to its right? */
export function differenceHash(image: GrayImage): string {
  const grid = shrink(image, 9, 8);
  let hash = '';
  for (let row = 0; row < 8; row++) {
    let byte = 0;
    for (let column = 0; column < 8; column++) {
      byte = byte * 2 + (grid[row * 9 + column]! > grid[row * 9 + column + 1]! ? 1 : 0);
    }
    hash += byte.toString(16).padStart(2, '0');
  }
  return hash;
}

/** Number of differing bits, 0 (same picture) to 64. */
export function hashDistance(a: string, b: string): number {
  let distance = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    let bits = (parseInt(a[i] ?? '0', 16) ^ parseInt(b[i] ?? '0', 16)) & 15;
    while (bits) { distance += bits & 1; bits >>= 1; }
  }
  return distance;
}

/** Best alignment of two grids: how far the camera moved, and what still differs. */
function compareGrids(
  previous: Float32Array, current: Float32Array, columns: number, rows: number,
): { dx: number; dy: number; residual: number } {
  let best = { dx: 0, dy: 0, residual: Infinity };
  for (let dy = -MAX_SHIFT; dy <= MAX_SHIFT; dy++) {
    for (let dx = -MAX_SHIFT; dx <= MAX_SHIFT; dx++) {
      let sum = 0;
      let count = 0;
      for (let y = Math.max(0, dy); y < Math.min(rows, rows + dy); y++) {
        for (let x = Math.max(0, dx); x < Math.min(columns, columns + dx); x++) {
          sum += Math.abs(current[y * columns + x]! - previous[(y - dy) * columns + x - dx]!);
          count++;
        }
      }
      if (!count) continue;
      const residual = sum / count;
      // Ties go to the smaller shift, so an unchanged flat picture counts as still.
      if (residual < best.residual - 1e-6
        || (residual < best.residual + 1e-6 && dx * dx + dy * dy < best.dx ** 2 + best.dy ** 2)) {
        best = { dx, dy, residual };
      }
    }
  }
  return best;
}

/** Measures frames one at a time, so a long clip never has to fit in memory. */
export function createFrameMeter(fps: number): (image: GrayImage) => FrameSample {
  let previous: Float32Array | null = null;
  let index = 0;
  return (image) => {
    const long = Math.max(image.width, image.height);
    const columns = Math.max(4, Math.round((GRID_LONG_EDGE * image.width) / long));
    const rows = Math.max(4, Math.round((GRID_LONG_EDGE * image.height) / long));
    const grid = shrink(image, columns, rows);
    const change = previous && previous.length === grid.length
      ? compareGrids(previous, grid, columns, rows)
      : { dx: 0, dy: 0, residual: 0 };
    previous = grid;
    const cut = change.residual > CUT_DIFFERENCE;
    return {
      t: index++ / fps,
      // Real phone footage lands between about 0.25 (crisp) and 0.6 (smeared).
      sharp: percent((0.6 - blurAmount(image)) / 0.35),
      luma: mean(Array.from(grid)),
      action: cut ? 0 : change.residual,
      shiftX: cut ? 0 : (change.dx * 100) / GRID_LONG_EDGE,
      shiftY: cut ? 0 : (change.dy * 100) / GRID_LONG_EDGE,
      cut,
      hash: differenceHash(image),
    };
  };
}

/** Loudness in dBFS for every `1 / fps` seconds of 16-bit mono audio. */
export function loudnessPerSample(samples: Int16Array, sampleRate: number, fps: number): number[] {
  const step = sampleRate / fps;
  const out: number[] = [];
  for (let start = 0; start < samples.length; start += step) {
    const from = Math.floor(start);
    const to = Math.min(samples.length, Math.floor(start + step));
    if (to <= from) break;
    let sum = 0;
    for (let i = from; i < to; i++) sum += (samples[i]! / 32768) ** 2;
    out.push(10 * Math.log10(sum / (to - from) + 1e-10));
  }
  return out;
}

function lightScore(luma: number): number {
  if (luma < 70) return percent((luma - 15) / 55);
  if (luma > 190) return percent((245 - luma) / 55);
  return 100;
}

function flagsFor(sharp: number, luma: number, steady: number, action: number, still: boolean): MomentFlag[] {
  const flags: MomentFlag[] = [];
  if (sharp < 25) flags.push('blurry');
  if (luma < 35) flags.push('dark');
  if (luma > 225) flags.push('overexposed');
  if (steady < 35) flags.push('shaky');
  if (!still && action < 7) flags.push('still');
  return flags;
}

export function measurePhoto(image: GrayImage): Moment {
  const { sharp, luma, hash } = createFrameMeter(1)(image);
  return {
    startSeconds: 0, endSeconds: 0, peakSeconds: 0,
    sharp, action: 0, steady: 100, light: lightScore(luma), sound: 0, hash,
    flags: flagsFor(sharp, luma, 100, 0, true),
  };
}

function measureWindow(frames: readonly FrameSample[], loudness: readonly number[], usualLoudness: number, first: number, fps: number): Moment {
  const action = mean(frames.map((frame) => frame.action));
  const peak = frames.reduce((best, frame) => (frame.action > best.action ? frame : best));
  // A smooth pan is fine; a change of direction from one sample to the next is not.
  const jitter = mean(frames.slice(1).map((frame, i) =>
    Math.hypot(frame.shiftX - frames[i]!.shiftX, frame.shiftY - frames[i]!.shiftY)));
  const sharp = Math.round(median(frames.map((frame) => frame.sharp)));
  const luma = mean(frames.map((frame) => frame.luma));
  const steady = percent(1 - jitter / 6);
  const actionScore = percent(action / 20);
  const loudest = Math.max(-100, ...loudness.slice(first, first + frames.length));
  const middle = frames[Math.floor(frames.length / 2)]!;
  return {
    startSeconds: frames[0]!.t,
    endSeconds: frames.at(-1)!.t + 1 / fps,
    peakSeconds: peak.t,
    sharp, action: actionScore, steady, light: lightScore(luma),
    sound: loudest > -45 ? percent((loudest - usualLoudness) / 24) : 0,
    hash: middle.hash,
    flags: flagsFor(sharp, luma, steady, actionScore, false),
  };
}

/** 0..100, before anyone has looked at the picture. */
export function momentScore(moment: Moment, isPhoto: boolean, hasFace?: boolean): number {
  const base = isPhoto
    ? moment.sharp * 0.65 + moment.light * 0.35
    : moment.sharp * 0.35 + moment.action * 0.3 + moment.sound * 0.15 + moment.steady * 0.1 + moment.light * 0.1;
  // Not finding a face is weak evidence (small or turned heads are missed), so it costs little.
  const face = hasFace === undefined ? 0 : hasFace ? 12 : -6;
  const unusable = moment.flags.some((flag) => flag === 'blurry' || flag === 'dark' || flag === 'overexposed');
  return Math.round(clamp(base * 0.88 + face - (unusable ? 25 : 0), 0, 100));
}

/** The best separate stretches of one clip, best first. A clip always gets at least one. */
export function pickMoments(
  frames: readonly FrameSample[],
  loudness: readonly number[],
  options: { fps: number; momentSeconds: number; perClip: number },
): Moment[] {
  if (!frames.length) return [];
  const { fps, perClip } = options;
  const length = Math.min(frames.length, Math.max(1, Math.round(options.momentSeconds * fps)));
  const hop = Math.max(1, Math.round(fps / 2));
  const usualLoudness = median(loudness);
  const windows: Moment[] = [];
  const spansCut: Moment[] = [];
  for (let first = 0; first + length <= frames.length; first += hop) {
    const part = frames.slice(first, first + length);
    const window = measureWindow(part, loudness, usualLoudness, first, fps);
    // The first sample of a window may itself follow a cut; that is a clean start.
    (part.slice(1).some((frame) => frame.cut) ? spansCut : windows).push(window);
  }
  const candidates = windows.length ? windows : spansCut;
  candidates.sort((a, b) => momentScore(b, false) - momentScore(a, false) || a.startSeconds - b.startSeconds);
  const picked: Moment[] = [];
  for (const candidate of candidates) {
    if (picked.length >= perClip) break;
    // Only the first pick of a clip may be a poor one.
    if (picked.length && candidate.flags.some((flag) => flag !== 'still' && flag !== 'shaky')) continue;
    if (picked.some((other) => candidate.startSeconds < other.endSeconds && other.startSeconds < candidate.endSeconds)) continue;
    picked.push(candidate);
  }
  return picked;
}

/** Bits that may differ between two shots of the same burst. */
export const SAME_PICTURE_DISTANCE = 8;

/** For each entry of a best-first list, the index of an earlier near-identical one of the same kind. */
export function findRepeats(entries: readonly { hash: string; kind: string }[]): (number | undefined)[] {
  const kept: number[] = [];
  return entries.map(({ hash, kind }, index) => {
    const match = kept.find((other) =>
      entries[other]!.kind === kind && hashDistance(entries[other]!.hash, hash) <= SAME_PICTURE_DISTANCE);
    if (match === undefined) kept.push(index);
    return match;
  });
}
