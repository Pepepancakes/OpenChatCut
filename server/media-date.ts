// When a photo or video was taken, as local wall-clock time.
//
// Phones write it in different places, and copies lose it:
// - photos: EXIF DateTimeOriginal, already local time;
// - iPhone videos: com.apple.quicktime.creationdate, local time plus an offset;
// - other videos: the container's creation_time, in UTC, which editing or
//   exporting the clip rewrites;
// - file names: PXL_20260704_183012345 (UTC), IMG_20260704_183012, and copies
//   from chat apps such as IMG-20260704-WA0003 (day only).
// The file's modified time is the last resort. It is often the day the file was
// downloaded, so callers get told which source was used.
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import type { MediaDate } from '../shared/agent-local-media.ts';
import { ffprobeBin } from './media-binaries.ts';
import { spawnMediaProcess } from './media-process.ts';
import { TaskLimiter } from './task-limiter.ts';

const PROBE_TIMEOUT_MS = 10_000;
const MAX_PROBE_OUTPUT = 64 * 1024;
const MAX_CACHED_DATES = 20_000;
const EXIF_IFD_POINTER = 0x8769;
/** DateTimeOriginal, then CreateDate. DateTime (0x0132) changes when a photo is edited. */
const EXIF_DATE_TAGS = [0x9003, 0x9004];

const pad = (value: number): string => String(value).padStart(2, '0');

/** `YYYY-MM-DDTHH:MM:SS`, or null when the parts are not a real, plausible date. */
function wallClock(
  year: number, month: number, day: number, hour = 0, minute = 0, second = 0,
): string | null {
  // An unset camera clock reads 1904, 1970 or 1980; a wrong one can be in the future.
  if (!(year >= 1990 && year <= new Date().getFullYear() + 1)) return null;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

/** An instant, as this computer's clock would have shown it. */
function localWallClock(time: number): string | null {
  const date = new Date(time);
  return Number.isNaN(time) ? null : wallClock(
    date.getFullYear(), date.getMonth() + 1, date.getDate(),
    date.getHours(), date.getMinutes(), date.getSeconds(),
  );
}

export interface NameDate {
  readonly takenAt: string;
  /** False when the name holds only a day. */
  readonly hasTime: boolean;
}

export function dateFromFileName(path: string): NameDate | null {
  const name = basename(path);
  const match = /(?<!\d)((?:19|20)\d\d)([-_.]?)(\d\d)\2(\d\d)(?:(?:[-_ T.]|\sat\s)+(\d\d)[-_.:h]?(\d\d)[-_.:m]?(\d\d)(\d{3})?)?(?!\d)/
    .exec(name);
  if (!match) return null;
  const [year, month, day] = [match[1], match[3], match[4]].map(Number) as [number, number, number];
  if (match[5] !== undefined) {
    const [hour, minute, second] = [match[5], match[6], match[7]].map(Number) as [number, number, number];
    const local = wallClock(year, month, day, hour, minute, second);
    // Pixel phones name files in UTC.
    const takenAt = local && /^PXL_/i.test(name)
      ? localWallClock(Date.UTC(year, month - 1, day, hour, minute, second))
      : local;
    if (takenAt) return { takenAt, hasTime: true };
  }
  const takenAt = wallClock(year, month, day);
  return takenAt ? { takenAt, hasTime: false } : null;
}

/** The capture date in an EXIF block, with or without its `Exif\0\0` prefix. */
export function dateFromExif(block: Buffer): string | null {
  const tiff = block.toString('latin1', 0, 4) === 'Exif' ? block.subarray(6) : block;
  const order = tiff.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const u16 = (at: number) => (order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (order === 'II' ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  /** Offset of a tag's 4-byte value field, or null. */
  const valueField = (ifd: number, tag: number): number | null => {
    const count = u16(ifd);
    for (let index = 0; index < count; index += 1) {
      const entry = ifd + 2 + index * 12;
      if (u16(entry) === tag) return entry + 8;
    }
    return null;
  };
  try {
    const pointer = valueField(u32(4), EXIF_IFD_POINTER);
    if (pointer === null) return null;
    const exifIfd = u32(pointer);
    for (const tag of EXIF_DATE_TAGS) {
      const field = valueField(exifIfd, tag);
      if (field === null) continue;
      const start = u32(field);
      const match = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(tiff.toString('latin1', start, start + 19));
      const taken = match && wallClock(...match.slice(1, 7).map(Number) as Parameters<typeof wallClock>);
      if (taken) return taken;
    }
  } catch (error) {
    // A truncated block points past its own end.
    if (!(error instanceof RangeError)) throw error;
  }
  return null;
}

type SharpFactory = (input: string, options: { failOn: 'none' }) => { metadata(): Promise<{ exif?: Buffer }> };

async function photoDate(path: string): Promise<string | null> {
  const sharp = createRequire(import.meta.url)('sharp') as SharpFactory;
  const { exif } = await sharp(path, { failOn: 'none' }).metadata();
  return exif ? dateFromExif(exif) : null;
}

export interface VideoDates {
  /** Written once by an iPhone and kept through edits. */
  readonly original: string | null;
  /** The container's own date, which an edited copy rewrites. */
  readonly container: string | null;
}

export function videoDatesFromTags(tags: Readonly<Record<string, unknown>>): VideoDates {
  const apple = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(String(tags['com.apple.quicktime.creationdate'] ?? ''));
  return {
    original: apple ? wallClock(...apple.slice(1, 7).map(Number) as Parameters<typeof wallClock>) : null,
    container: typeof tags.creation_time === 'string' ? localWallClock(Date.parse(tags.creation_time)) : null,
  };
}

function probeTags(path: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const child = spawnMediaProcess(ffprobeBin(), [
      '-v', 'error', '-print_format', 'json',
      '-show_entries', 'format_tags=creation_time,com.apple.quicktime.creationdate', path,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), PROBE_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => {
      if (output.length < MAX_PROBE_OUTPUT) output += chunk.toString('utf8');
    });
    child.stderr.resume();
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('close', () => {
      clearTimeout(timer);
      try {
        resolve((JSON.parse(output) as { format?: { tags?: Record<string, unknown> } }).format?.tags ?? {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

const limiter = new TaskLimiter(6);
const cache = new Map<string, Promise<MediaDate>>();

async function readMediaDate(path: string, kind: 'image' | 'video', modifiedAt: number): Promise<MediaDate> {
  const name = dateFromFileName(path);
  let camera: string | null = null;
  try {
    if (kind === 'image') {
      camera = await limiter.run(() => photoDate(path));
    } else {
      const dates = await limiter.run(async () => videoDatesFromTags(await probeTags(path)));
      // A phone's own file name outlives an edit; the container date does not.
      camera = dates.original ?? (name?.hasTime ? null : dates.container);
    }
  } catch {
    // Unreadable or unsupported file: the name and modified time still help.
  }
  if (camera) return { takenAt: camera, dateSource: 'camera' };
  if (name) return { takenAt: name.takenAt, dateSource: 'filename' };
  return { takenAt: localWallClock(modifiedAt) ?? '', dateSource: 'modified' };
}

/** Cached per file version, so paging through a year reads each file once. */
export function mediaDate(
  file: { readonly path: string; readonly size: number; readonly modifiedAt: number },
  kind: 'image' | 'video',
): Promise<MediaDate> {
  const key = `${file.path}\0${file.size}\0${file.modifiedAt}`;
  let date = cache.get(key);
  if (!date) {
    if (cache.size >= MAX_CACHED_DATES) cache.clear();
    date = readMediaDate(file.path, kind, file.modifiedAt);
    cache.set(key, date);
  }
  return date;
}
