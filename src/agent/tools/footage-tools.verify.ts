import assert from 'node:assert/strict';
import type { AgentContext } from '../context';
import type { MediaAsset } from '../../editor/types';
import { faceTiles, mergeFaces } from '../../footage/faces';
import {
  blurAmount, createFrameMeter, findRepeats, hashDistance, pickMoments, type FrameSample, type GrayImage,
} from '../../footage/scan';
import { scanFootage, type ScanFile, type ScannedMoment } from './footage-tools';

// ── Camera movement is told apart from movement in the picture ──
const textured = (offset: number, box: number | null): GrayImage => {
  const width = 480;
  const height = 270;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inBox = box !== null && x >= box && x < box + 90 && y >= 90 && y < 180;
      data[y * width + x] = inBox ? 250 : 110 + 50 * Math.sin((x + offset) / 23) + 40 * Math.sin(y / 17 + (x + offset) / 61);
    }
  }
  return { width, height, data };
};
{
  const pan = createFrameMeter(6);
  pan(textured(0, null));
  const panned = pan(textured(20, null));
  assert.ok(Math.abs(panned.shiftX) > 3 && panned.action < 4, `a pan is the camera, not action (${panned.action})`);
  const move = createFrameMeter(6);
  move(textured(0, 60));
  const moved = move(textured(0, 200));
  assert.ok(moved.shiftX === 0 && moved.action > 8, `a moving subject is action (${moved.action})`);
}
assert.equal(blurAmount({ width: 8, height: 8, data: new Uint8Array(64).fill(90) }), 1, 'a blank picture has no detail');

// ── Picking ──
const frame = (t: number, patch: Partial<FrameSample> = {}): FrameSample => ({
  t, sharp: 90, luma: 120, action: 2, shiftX: 0, shiftY: 0, cut: false, hash: '0'.repeat(16), ...patch,
});
const options = { fps: 6, momentSeconds: 2, perClip: 3 };
{
  const frames = Array.from({ length: 60 }, (_, i) => frame(i / 6, { action: i >= 30 && i < 42 ? 18 : 2, sharp: i >= 48 ? 5 : 90 }));
  const moments = pickMoments(frames, [], options);
  assert.equal(moments[0]!.startSeconds, 5);
  for (const [i, a] of moments.entries()) for (const b of moments.slice(i + 1)) {
    assert.ok(a.endSeconds <= b.startSeconds + 1e-9 || b.endSeconds <= a.startSeconds + 1e-9, 'moments never overlap');
  }
  assert.ok(!moments.some((moment) => moment.flags.includes('blurry')), 'a blurred stretch is not offered next to good ones');
  const allBlurred = pickMoments(frames.map((f) => ({ ...f, sharp: 0 })), [], options);
  assert.equal(allBlurred.length, 1, 'a poor clip still gets one entry, so nothing disappears silently');
  assert.deepEqual(allBlurred[0]!.flags.includes('blurry'), true);
  const withCut = pickMoments(frames.map((f, i) => ({ ...f, cut: i === 36 })), [], options);
  assert.ok(withCut.every((m) => !(m.startSeconds < 6 && m.endSeconds > 6.01)), 'a moment does not span a cut');
  assert.equal(pickMoments(frames.slice(0, 4), [], options).length, 1, 'a clip shorter than a moment works');
  assert.deepEqual(pickMoments([], [], options), []);
}

// ── Near-copies ──
assert.equal(hashDistance('0000000000000000', '000000000000000f'), 4);
assert.deepEqual(findRepeats([
  { hash: '0000000000000000', kind: 'image' },
  { hash: 'ffffffffffffffff', kind: 'image' },
  { hash: '0000000000000003', kind: 'image' },
  { hash: '0000000000000003', kind: 'video' },
]), [undefined, undefined, 0, undefined]);

// ── Faces: tiles cover the picture, one face counts once ──
for (const [width, height] of [[960, 540], [540, 960], [960, 960], [960, 200]] as const) {
  const [, ...tiles] = faceTiles(width, height);
  for (let y = 0; y < height; y += 20) for (let x = 0; x < width; x += 20) {
    assert.ok(tiles.some((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h), `${width}x${height} at ${x},${y}`);
  }
  assert.ok(tiles.every((t) => t.x >= 0 && t.y >= 0 && t.x + t.w <= width && t.y + t.h <= height));
}
assert.equal(mergeFaces([
  { x: 0.4, y: 0.4, w: 0.1, h: 0.1, score: 0.9 },
  { x: 0.41, y: 0.41, w: 0.1, h: 0.1, score: 0.7 },
  { x: 0.7, y: 0.4, w: 0.2, h: 0.2, score: 0.6 },
]).length, 2);

// ── The tool: resumes, ranks, and never writes ──
const asset = (id: string, kind: MediaAsset['kind']): MediaAsset => ({ id, name: `${id}.x`, kind, src: `/media/uploads/${id}`, durationInFrames: 300 });
const assets = [asset('aa1', 'video'), asset('aa2', 'video'), asset('b', 'image'), asset('song', 'audio')];
const ctx = {
  getDoc: () => ({ assets }),
  getState: () => ({ fps: 30 }),
  get commands(): never { throw new Error('scan_footage must not edit the project'); },
} as unknown as AgentContext;
const moment = (patch: Partial<ScannedMoment>): ScannedMoment => ({
  startSeconds: 1.5, endSeconds: 4.5, peakSeconds: 2, sharp: 90, action: 80, steady: 90, light: 100, sound: 10,
  hash: '0'.repeat(16), flags: [], faces: null, ...patch,
});
const scanned: string[] = [];
let broken = true;
const scan: ScanFile = async (file) => {
  scanned.push(file.id);
  if (file.id === 'aa2' && broken) throw new Error('media not found; it may be offline');
  return { durationSeconds: 10, hasSound: true, moments: [moment(file.id === 'aa1' ? { action: 10 } : {})] };
};
interface Answer {
  done?: boolean; scanned?: number; error?: string; nextOffset?: number; note?: string;
  moments?: { rank: number; assetId: string; sourceStartFrame?: number; sourceDurationInFrames?: number; sameAs?: unknown }[];
  failed?: { assetId: string }[];
}
const run = async (args: Record<string, unknown>, budget?: number): Promise<Answer> => await scanFootage(args, ctx, scan, budget) as Answer;

const first = await run({}, 0);
assert.deepEqual([first.done, first.scanned], [false, 1], 'out of time after one file, but always at least one');
assert.equal((await run({}, 0)).done, false);
const last = await run({}, 0);
assert.equal(last.done, true);
assert.deepEqual([...scanned].sort(), ['aa1', 'aa2', 'b'], 'each file once, music never');
assert.deepEqual(last.failed?.map((entry) => entry.assetId), ['aa2'], 'a file that fails is named');
assert.match(last.note ?? '', /check every picture for faces/);
broken = false;
const retried = await run({});
assert.equal(retried.failed, undefined, 'a failed file is tried again');
assert.equal(retried.moments!.length, 3);
const video = retried.moments!.find((entry) => entry.assetId === 'aa2')!;
assert.deepEqual([video.sourceStartFrame, video.sourceDurationInFrames], [45, 90], 'ready to pass to edit_item');
assert.ok(retried.moments!.find((entry) => entry.assetId === 'aa1')!.sameAs, 'the weaker of two near-identical clips points at the better');
const page = await run({ limit: 2 });
assert.deepEqual([page.moments!.length, page.nextOffset], [2, 2]);
assert.deepEqual((await run({ limit: 2, offset: 2 })).moments!.map((entry) => entry.rank), [3]);
assert.match((await run({ assetIds: ['aa'] })).error!, /more than one/);
assert.match((await run({ assetIds: ['song'] })).error!, /no video or photo/);
assert.match((await run({ assetIds: [] })).error!, /at least one/);

console.log('scan_footage checks passed');
