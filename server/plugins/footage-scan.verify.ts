import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ffmpegBin } from '../media-binaries.ts';
import { createPgmReader, measureFootage } from './footage-scan.ts';
import { momentScore, pickMoments, type GrayImage } from '../../src/footage/scan.ts';

// ── Picture stream: any split of the bytes gives the same pictures ──
{
  const picture = (value: number): Buffer => Buffer.concat([Buffer.from('P5\n4 2\n255\n'), Buffer.alloc(8, value)]);
  const stream = Buffer.concat([picture(10), picture(0x50), picture(0x0a)]);
  for (const size of [1, 3, 11, stream.length]) {
    const seen: GrayImage[] = [];
    const read = createPgmReader((image) => seen.push(image));
    for (let i = 0; i < stream.length; i += size) read(stream.subarray(i, i + size));
    assert.deepEqual(seen.map((image) => [image.width, image.height, image.data[0], image.data.length]),
      [[4, 2, 10, 8], [4, 2, 0x50, 8], [4, 2, 0x0a, 8]], `chunks of ${size}`);
  }
  assert.throws(() => createPgmReader(() => {})(Buffer.alloc(64, 1)), /unexpected picture data/);
}

const work = await mkdtemp(join(tmpdir(), 'openchatcut-footage-verify-'));
try {
  const make = (name: string, args: string[]): string => {
    const file = join(work, name);
    const result = spawnSync(ffmpegBin(), ['-hide_banner', '-loglevel', 'error', '-y', ...args, file], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return file;
  };

  // Still for 4 s, then a box races about for 4 s with a loud tone at 6 s.
  const clip = make('clip.mp4', [
    '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=8,trim=end_frame=1,loop=239:1,setpts=N/30/TB',
    '-f', 'lavfi', '-i', 'color=c=white:s=160x160:r=30:d=8',
    '-f', 'lavfi', '-i', "aevalsrc='(0.01+0.5*between(t,6,6.4))*sin(440*2*PI*t)':d=8:s=44100",
    '-filter_complex', "[0][1]overlay=x='240+if(gt(t,4),220*sin(t*7),0)':y=100[v]",
    '-map', '[v]', '-map', '2:a', '-pix_fmt', 'yuv420p', '-shortest',
  ]);
  const before = await readFile(clip);
  const measured = await measureFootage(clip, 'video');
  assert.ok(measured.kind === 'video');
  assert.equal(measured.frames.length, 48);
  const [best, second] = pickMoments(measured.frames, measured.loudness, { fps: measured.fps, momentSeconds: 3, perClip: 2 });
  assert.ok(best!.startSeconds >= 3.5 && best!.endSeconds > 6, `the lively, loud part wins (${best!.startSeconds})`);
  assert.ok(best!.sound > 40, `the tone is heard (${best!.sound})`);
  assert.ok(second!.flags.includes('still'), 'the quiet part is marked still');
  assert.deepEqual(await readFile(clip), before, 'the source file is untouched');

  // A clip without sound, held upright.
  const silent = await measureFootage(make('silent.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=2', '-pix_fmt', 'yuv420p']), 'video');
  assert.ok(silent.kind === 'video' && silent.loudness.length === 0 && silent.frames.length === 12);

  // Photos: a soft copy and a dark copy both fall behind the original.
  const photo = async (name: string, filter: string) => {
    const result = await measureFootage(make(name, ['-f', 'lavfi', '-i', 'mandelbrot=s=1280x960', '-vf', filter, '-frames:v', '1']), 'image');
    assert.ok(result.kind === 'image');
    return result.photo;
  };
  const crisp = await photo('crisp.jpg', 'eq=brightness=0.15');
  const soft = await photo('soft.jpg', 'eq=brightness=0.15,gblur=sigma=14');
  const dark = await photo('dark.jpg', 'eq=brightness=0.15,lutyuv=y=16+(val-16)*0.08');
  assert.ok(soft.flags.includes('blurry') && !crisp.flags.includes('blurry'), `${crisp.sharp} vs ${soft.sharp}`);
  assert.ok(dark.flags.includes('dark') && !crisp.flags.includes('dark'));
  assert.ok(momentScore(crisp, true) > momentScore(soft, true) + 20 && momentScore(crisp, true) > momentScore(dark, true) + 20);

  await assert.rejects(measureFootage(join(work, 'missing.mp4'), 'video'));
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(measureFootage(clip, 'video', cancelled.signal), /cancelled/);
} finally {
  await rm(work, { recursive: true, force: true });
}
console.log('footage scan server checks passed');
