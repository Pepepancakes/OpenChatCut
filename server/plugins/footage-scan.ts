// POST /api/scan-footage       — measure one video or photo, return its best moments.
// GET  /api/scan-footage/frame — one still, large enough for face detection.
// Everything runs through the bundled ffmpeg on this computer.
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { stat } from 'node:fs/promises';
import { ffmpegBin, ffprobeBin } from '../media-binaries.ts';
import { resolveHwDecodeArgs } from '../media-acceleration.ts';
import { resolveUploadFile, uploadNameOfSource } from '../media-dir.ts';
import { ffmpegThreadArgs, spawnMediaProcess } from '../media-process.ts';
import {
  createFrameMeter, loudnessPerSample, measurePhoto, pickMoments,
  SCAN_EDGE, SCAN_FPS, SCAN_MAX_SAMPLES,
  type FrameSample, type GrayImage, type Moment,
} from '../../src/footage/scan.ts';

const MAX_JSON = 16 * 1024;
const SCAN_TIMEOUT_MS = 10 * 60_000;
const AUDIO_RATE = 8000;
const FRAME_EDGE = 960;
const CACHE_LIMIT = 1000;

const fitWithin = (edge: number): string =>
  `scale=${edge}:${edge}:force_original_aspect_ratio=decrease:force_divisible_by=2`;

function run(command: string, args: string[], signal: AbortSignal | undefined, onData: (chunk: Buffer) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('scan cancelled')); return; }
    const child = spawnMediaProcess(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let failure: Error | null = null;
    const stop = (error: Error): void => { failure ??= error; child.kill('SIGKILL'); };
    const onAbort = (): void => stop(new Error('scan cancelled'));
    const timer = setTimeout(() => stop(new Error('scan timed out')), SCAN_TIMEOUT_MS);
    signal?.addEventListener('abort', onAbort, { once: true });
    const settle = (error: Error | null): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error); else resolve();
    };
    child.stdout!.on('data', (chunk: Buffer) => {
      if (failure) return;
      try { onData(chunk); } catch (error) { stop(error instanceof Error ? error : new Error(String(error))); }
    });
    child.stderr!.on('data', (chunk: Buffer) => { stderr = (stderr + String(chunk)).slice(-4000); });
    child.on('error', (error) => settle(failure ?? error));
    child.on('close', (code) => settle(failure ?? (code === 0 ? null : new Error(`ffmpeg exit ${code}: ${stderr.slice(-400)}`))));
  });
}

/** Splits ffmpeg's stream of binary PGM pictures ("P5\n<w> <h>\n255\n<pixels>"). */
export function createPgmReader(onImage: (image: GrayImage) => void): (chunk: Buffer) => void {
  let pending: Buffer[] = [];
  let size = 0;
  let needed = 1;
  return (chunk) => {
    pending.push(chunk);
    size += chunk.length;
    if (size < needed) return;
    let buffer = pending.length === 1 ? pending[0]! : Buffer.concat(pending);
    for (;;) {
      const header = /^P5\s(\d+)\s(\d+)\s255\s/.exec(buffer.toString('latin1', 0, 32));
      if (!header) {
        if (buffer.length >= 32) throw new Error('unexpected picture data from ffmpeg');
        needed = buffer.length + 1;
        break;
      }
      const width = Number(header[1]);
      const height = Number(header[2]);
      const end = header[0].length + width * height;
      if (buffer.length < end) { needed = end; break; }
      onImage({ width, height, data: buffer.subarray(header[0].length, end) });
      buffer = buffer.subarray(end);
    }
    pending = buffer.length ? [buffer] : [];
    size = buffer.length;
  };
}

async function readPictures(file: string, filter: string, signal: AbortSignal | undefined, onImage: (image: GrayImage) => void, still: boolean): Promise<void> {
  await run(ffmpegBin(), [
    '-nostdin', '-hide_banner', '-loglevel', 'error', ...ffmpegThreadArgs(),
    ...(still ? [] : await resolveHwDecodeArgs(ffmpegBin(), undefined)),
    '-i', file, '-map', '0:v:0', '-an', ...(still ? ['-frames:v', '1'] : []),
    '-vf', filter, '-pix_fmt', 'gray', '-c:v', 'pgm', '-f', 'image2pipe', 'pipe:1',
  ], signal, createPgmReader(onImage));
}

interface ProbedMedia { durationSeconds: number; hasAudio: boolean }

async function probe(file: string, signal?: AbortSignal): Promise<ProbedMedia> {
  let output = '';
  await run(ffprobeBin(), [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file,
  ], signal, (chunk) => { output += String(chunk); });
  const parsed = JSON.parse(output) as { format?: { duration?: string }; streams?: { codec_type?: string }[] };
  return {
    durationSeconds: Number(parsed.format?.duration) || 0,
    hasAudio: parsed.streams?.some((stream) => stream.codec_type === 'audio') ?? false,
  };
}

async function readLoudness(file: string, fps: number, signal?: AbortSignal): Promise<number[]> {
  const chunks: Buffer[] = [];
  await run(ffmpegBin(), [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-i', file,
    '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(AUDIO_RATE), '-f', 's16le', 'pipe:1',
  ], signal, (chunk) => { chunks.push(chunk); });
  const bytes = Buffer.concat(chunks);
  const samples = new Int16Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2);
  return loudnessPerSample(samples, AUDIO_RATE, fps);
}

export type FootageMeasurements =
  | { kind: 'image'; photo: Moment }
  | { kind: 'video'; durationSeconds: number; fps: number; frames: FrameSample[]; loudness: number[] };

export async function measureFootage(file: string, kind: 'video' | 'image', signal?: AbortSignal): Promise<FootageMeasurements> {
  if (kind === 'image') {
    let photo: Moment | null = null;
    await readPictures(file, fitWithin(SCAN_EDGE), signal, (image) => { photo ??= measurePhoto(image); }, true);
    if (!photo) throw new Error('the photo could not be read');
    return { kind, photo };
  }
  const { durationSeconds, hasAudio } = await probe(file, signal);
  const fps = Math.min(SCAN_FPS, SCAN_MAX_SAMPLES / Math.max(1, durationSeconds));
  const meter = createFrameMeter(fps);
  const frames: FrameSample[] = [];
  const [loudness] = await Promise.all([
    hasAudio ? readLoudness(file, fps, signal) : [],
    readPictures(file, `fps=${fps.toFixed(4)},${fitWithin(SCAN_EDGE)}`, signal, (image) => { frames.push(meter(image)); }, false),
  ]);
  if (!frames.length) throw new Error('no pictures could be read from the video');
  return { kind, durationSeconds, fps, frames, loudness };
}

const cache = new Map<string, Promise<FootageMeasurements>>();

async function cachedMeasurements(file: string, kind: 'video' | 'image', signal: AbortSignal): Promise<FootageMeasurements> {
  const { size, mtimeMs } = await stat(file);
  const key = [kind, size, mtimeMs, file].join(':');
  const known = cache.get(key);
  if (known) return known;
  const pending = measureFootage(file, kind, signal);
  cache.set(key, pending);
  pending.catch(() => cache.delete(key));
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return pending;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_JSON) throw new Error('body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
}

function mediaFile(src: unknown): string | null {
  const name = uploadNameOfSource(String(src ?? ''));
  return name ? resolveUploadFile(name) : null;
}

const within = (value: unknown, fallback: number, low: number, high: number): number => {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(low, Math.min(high, number)) : fallback;
};

export function footageScanPlugin(): Plugin {
  return {
    name: 'openchatcut-footage-scan',
    configureServer(server) {
      server.middlewares.use('/api/scan-footage', async (req, res) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const path = url.pathname.replace(/\/+$/, '');
        const cancel = new AbortController();
        res.on('close', () => { if (!res.writableEnded) cancel.abort(); });
        try {
          if (path === '/frame' && req.method === 'GET') {
            const file = mediaFile(url.searchParams.get('src'));
            if (!file) { sendJson(res, 404, { error: 'media not found' }); return; }
            const seconds = within(url.searchParams.get('seconds'), 0, 0, 1e6);
            const chunks: Buffer[] = [];
            await run(ffmpegBin(), [
              '-nostdin', '-hide_banner', '-loglevel', 'error',
              ...(seconds > 0 ? ['-ss', String(seconds)] : []), '-i', file,
              '-map', '0:v:0', '-frames:v', '1', '-vf', fitWithin(FRAME_EDGE),
              '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1',
            ], cancel.signal, (chunk) => { chunks.push(chunk); });
            if (!chunks.length) { sendJson(res, 404, { error: 'no frame at that time' }); return; }
            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/jpeg');
            res.end(Buffer.concat(chunks));
            return;
          }
          if (path || req.method !== 'POST') { sendJson(res, 404, { error: 'not found' }); return; }
          const body = await readJson(req);
          if (body.kind !== 'video' && body.kind !== 'image') { sendJson(res, 400, { error: 'kind must be video or image' }); return; }
          const file = mediaFile(body.src);
          if (!file) { sendJson(res, 404, { error: 'media not found; it may be offline' }); return; }
          const measured = await cachedMeasurements(file, body.kind, cancel.signal);
          if (measured.kind === 'image') { sendJson(res, 200, { moments: [measured.photo] }); return; }
          sendJson(res, 200, {
            durationSeconds: measured.durationSeconds,
            hasSound: measured.loudness.length > 0,
            moments: pickMoments(measured.frames, measured.loudness, {
              fps: measured.fps,
              momentSeconds: within(body.momentSeconds, 3, 1, 15),
              perClip: Math.round(within(body.perClip, 2, 1, 6)),
            }),
          });
        } catch (error) {
          if (!res.writableEnded) sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
        }
      });
    },
  };
}
