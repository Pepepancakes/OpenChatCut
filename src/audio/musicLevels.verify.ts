// Runnable check: `npx tsx src/audio/musicLevels.verify.ts`.
// Verification: band levels follow synthetic sound, the tool maps clip timing and volume,
// and the family-mashup overlay code draws what was measured.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Babel from '@babel/standalone';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { interpolate, interpolateColors, random } from 'remotion';
import type { AgentContext } from '../agent/context';
import { syncGraphicToMusic } from '../agent/tools/music-levels-tools';
import type { TimelineItem } from '../editor/types';
import { prepareTemplate } from '../template-host';
import {
  encodeMusicLevels, measureMusicLevels, MUSIC_LEVEL_BANDS, musicLevelRate, propsWithoutMusicLevels,
} from './musicLevels';

const SR = 44_100;
const FPS = 30;

/** A 60 Hz thump of 0.1 s at each given second, with a steady quiet 5 kHz tone under it. */
function song(seconds: number, thumps: readonly number[], toneAmp = 0.02): Float32Array {
  const out = new Float32Array(SR * seconds);
  for (let i = 0; i < out.length; i++) out[i] = toneAmp * Math.sin((2 * Math.PI * 5000 * i) / SR);
  for (const at of thumps) {
    for (let i = 0; i < SR * 0.1; i++) out[Math.round(at * SR) + i]! += 0.8 * Math.sin((2 * Math.PI * 60 * i) / SR);
  }
  return out;
}

const always = (samples: Float32Array) => ({
  samples, sampleRate: SR, at: (seconds: number) => ({ sourceSeconds: seconds, gain: 1 }),
});
const BASS = 1;
const TREBLE = 20;

// ── Bass bars jump on the thump and fall away; the treble bar does not follow them ──
{
  const levels = measureMusicLevels([always(song(8, [2, 3, 4, 5, 6]))], 8)!;
  const at = (seconds: number, band: number) => levels.frames[Math.round(seconds * levels.rate)]![band]!;
  assert.equal(levels.frames.length, 8 * levels.rate);
  for (const thump of [2, 3, 4, 5, 6]) {
    assert.ok(at(thump + 0.05, BASS) > 0.9, `bass is up on the thump at ${thump}s (${at(thump + 0.05, BASS)})`);
    assert.ok(at(thump + 0.6, BASS) < 0.1, `bass has fallen after ${thump}s (${at(thump + 0.6, BASS)})`);
  }
  assert.ok(Math.abs(at(3.05, TREBLE) - at(3.6, TREBLE)) < 0.35, 'steady treble barely moves with the bass');
}

// ── Silence is not turned into movement ──
assert.equal(measureMusicLevels([always(new Float32Array(SR * 2))], 2), null);
assert.equal(measureMusicLevels([], 2), null);

// ── Encoded size stays bounded, and the agent never sees the raw string ──
{
  assert.equal(musicLevelRate(60), 30);
  assert.ok(musicLevelRate(3600) * 3600 * MUSIC_LEVEL_BANDS <= 240_000, 'long graphics use fewer steps');
  const encoded = encodeMusicLevels({ bands: 2, rate: 30, frames: [new Float32Array([0, 1])] });
  assert.equal(encoded, 'v1:2:30:A/');
  const props = { bpm: 128, musicLevels: encoded };
  const shown = propsWithoutMusicLevels(props);
  assert.equal(shown.bpm, 128);
  assert.ok(!shown.musicLevels.includes(encoded));
  assert.equal(props.musicLevels, encoded, 'the stored props are untouched');
}

// ── Tool: position, trim, speed, fade and split pieces map to the right moments ──
const skill = readFileSync('family/skills/family-mashup/SKILL.md', 'utf8').replace(/\r\n/g, '\n');
const overlayCode = /```jsx\n([\s\S]*?)```/.exec(skill)![1]!;
const graphic = {
  id: 'graphic', kind: 'motion-graphic', track: 'V2', name: 'overlay', code: overlayCode,
  startFrame: 0, durationInFrames: 8 * FPS, width: 1080, height: 1920, props: { bpm: 60 },
} as unknown as TimelineItem;
const clip = (patch: Partial<TimelineItem>) => ({
  id: 'music', kind: 'audio', track: 'A1', name: 'song', src: '/song.wav',
  startFrame: 0, durationInFrames: 8 * FPS, ...patch,
}) as TimelineItem;

async function sync(items: TimelineItem[], samples = song(12, [2, 6])) {
  let stored: string | undefined;
  const ctx = {
    getState: () => ({ fps: FPS, items }),
    getDoc: () => ({ assets: [] }),
    commands: { updateItemProps: (_id: string, patch: { musicLevels: string }) => { stored = patch.musicLevels; } },
  } as unknown as AgentContext;
  const result = await syncGraphicToMusic(
    { graphicItemId: 'graphic', musicItemIds: ['music'] }, ctx, async () => samples,
  ) as { ok?: boolean; error?: string };
  return { result, stored };
}
/** Seconds at which the bass bar rises from low to high. */
function hits(encoded: string): number[] {
  const [, bands, rate, data] = encoded.split(':') as [string, string, string, string];
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bass = Array.from({ length: data.length / Number(bands) }, (_, step) => alphabet.indexOf(data[step * Number(bands) + BASS]!));
  return bass.flatMap((level, step) => (level > 40 && (bass[step - 1] ?? 0) <= 40 ? [step / Number(rate)] : []));
}
async function assertHits(items: TimelineItem[], expected: number[], label: string) {
  const { result, stored } = await sync(items);
  assert.equal(result.ok, true, `${label}: ${result.error}`);
  const found = hits(stored!);
  assert.equal(found.length, expected.length, `${label}: found ${found}`);
  expected.forEach((at, i) => assert.ok(Math.abs(found[i]! - at) <= 0.07, `${label}: expected ${at}, found ${found[i]}`));
}
await assertHits([graphic, clip({})], [2, 6], 'plain');
await assertHits([graphic, clip({ startFrame: FPS })], [3, 7], 'music starts later');
await assertHits([graphic, clip({ srcInFrame: FPS })], [1, 5], 'trimmed start');
await assertHits([graphic, clip({ playbackRate: 2, durationInFrames: 6 * FPS })], [1, 3], 'double speed');
await assertHits([graphic, clip({ durationInFrames: 4 * FPS })], [2], 'music ends early');
await assertHits([{ ...graphic, startFrame: FPS }, clip({})], [1, 5], 'overlay starts later');
await assertHits(
  [{ ...graphic, startFrame: 4 * FPS, durationInFrames: 4 * FPS, srcInFrame: 4 * FPS, designDurationInFrames: 8 * FPS }, clip({})],
  [2, 6], 'second half of a split overlay keeps design time',
);

// ── Tool: refuses what cannot work instead of storing something wrong ──
assert.match((await sync([graphic, clip({ volume: 0 })])).result.error!, /no sound/);
assert.match((await sync([graphic, clip({ startFrame: 900 })])).result.error!, /no sound/);
assert.match((await sync([{ ...graphic, code: 'const A = ({ item }) => null;' }, clip({})])).result.error!, /cannot follow/);
assert.match((await sync([graphic])).result.error!, /no audio or video clip/);

// ── Overlay: bar heights are the measured levels, and it still works without them ──
await prepareTemplate(overlayCode); // the sandbox accepts it
// Compiled again here with plain frame and size hooks, since the real ones need a player.
const compiled = Babel.transform(overlayCode, { presets: [['react', { runtime: 'classic' }]] })!.code!;
function barHeights(seconds: number, props: Record<string, unknown>): number[] {
  const scope = {
    React, interpolate, interpolateColors, random,
    useCurrentFrame: () => Math.round(seconds * FPS),
    useVideoConfig: () => ({ fps: FPS }),
  };
  const Overlay = new Function(...Object.keys(scope), `${compiled}; return Component;`)(...Object.values(scope));
  const html = renderToStaticMarkup(React.createElement(Overlay, { item: { props } }));
  return [...html.matchAll(/flex:1;height:([\d.]+)px/g)].map((m) => Number(m[1]));
}
{
  const { stored } = await sync([graphic, clip({})]);
  const base = { bpm: 60, beatOffsetSeconds: 0, accentColor: '#00E5FF', secondaryColor: '#FF2BD6', showBars: true, countdownAtSeconds: -1, fontFamily: 'Anton' };
  const props = { ...base, musicLevels: stored };
  assert.equal(barHeights(2.05, props).length, MUSIC_LEVEL_BANDS);
  assert.ok(barHeights(2.05, props)[BASS]! > 200, 'bass bar is tall on the thump');
  assert.ok(barHeights(5, props)[BASS]! < 40, 'bass bar is short on a beat with no thump');
  assert.deepEqual(barHeights(20, props), Array(MUSIC_LEVEL_BANDS).fill(14), 'flat past the measured end');
  for (const musicLevels of [undefined, '', '(measured music levels, 5 characters)']) {
    assert.ok(Math.max(...barHeights(5, { ...base, musicLevels })) > 100, 'falls back to the beat pulse');
  }
}

console.log('music levels checks passed');
