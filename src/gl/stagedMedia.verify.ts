// A transition redraws both clips on canvases. They must land exactly where the
// CSS layers put them, or a zoomed clip jumps to its unzoomed size mid-cut.
import assert from 'node:assert/strict';
import { appearanceAt } from '../editor/clipFade';
import type { TimelineItem } from '../editor/types';
import { applyClipGeometry } from './stagedMedia';

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Records the 2D transform a canvas would hold. */
function mapPoint(item: Partial<TimelineItem>, frame: number, point: [number, number]) {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  const clips: number[][] = [];
  const ctx = {
    canvas: { width: 1080, height: 1920 },
    translate: (x: number, y: number) => { m = multiply(m, [1, 0, 0, 1, x, y]); },
    scale: (x: number, y: number) => { m = multiply(m, [x, 0, 0, y, 0, 0]); },
    rotate: (a: number) => { m = multiply(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    beginPath: () => {}, clip: () => {}, rect: (...r: number[]) => { clips.push(r); },
  } as unknown as CanvasRenderingContext2D;
  applyClipGeometry(ctx, { kind: 'image', durationInFrames: 60, ...item } as TimelineItem, frame);
  const [x, y] = point;
  return { at: [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]].map((v) => Math.round(v * 100) / 100), clips };
}

assert.deepEqual(mapPoint({}, 0, [100, 200]).at, [100, 200], 'an untouched clip is drawn in place');

// A photo push-in: scale 2 -> 3 and x 10% -> 20% sampled halfway.
const pushIn = { keyframes: {
  scale: [{ frame: 0, value: 2 }, { frame: 40, value: 3 }],
  x: [{ frame: 0, value: 10 }, { frame: 40, value: 20 }],
} };
assert.deepEqual(mapPoint(pushIn, 20, [540, 960]).at, [702, 960], 'the centre moves by 15% of the canvas width');
assert.deepEqual(mapPoint(pushIn, 20, [640, 960]).at, [952, 960], 'and the picture is 2.5x around it');
assert.equal(
  appearanceAt({ kind: 'image', durationInFrames: 60, ...pushIn } as unknown as TimelineItem, 20, false).foregroundStyle.transform,
  'translate(15%, 0%) rotate(0deg) scale(2.5, 2.5)',
  'the CSS layers use the same numbers',
);

const sideways = mapPoint({ transform: { rotation: 90 } }, 0, [540, 860]);
assert.deepEqual(sideways.at, [640, 960], 'rotation is clockwise around the centre, like CSS');

const cropped = mapPoint({ transform: { crop: { left: 0.1, bottom: 0.25 } } }, 0, [0, 0]);
assert.deepEqual(cropped.clips, [[108, 0, 972, 1440]], 'a flex crop is stored as canvas fractions and keeps its inset');

const zoomed = mapPoint({ zoom: { shape: 'instant', magnification: 2, focalPointX: 0, focalPointY: 0 } }, 10, [100, 100]);
assert.deepEqual(zoomed.at, [200, 200], 'builtin:zoom scales about its focal point');

console.log('stagedMedia.verify: transition inputs keep each clip transform, crop and zoom');
