import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { AceStepProcess } from './acestep-process.ts';
import {
  aceStepBaseUrl,
  aceStepRequestBody,
  fetchAceStepResult,
  generateAceStepMusic,
  parseAceStepOutcome,
} from './music-acestep.ts';
import type { MusicOptions } from './music-types.ts';
import { validateMusicRequest } from './music-validation.ts';

// ── request validation ──
const track = validateMusicRequest({ provider: 'acestep', prompt: 'techno', bpm: 128, durationSeconds: 75 });
assert.equal(track.mode, 't2m');
assert.equal(track.isInstrumental, true, 'no lyrics means instrumental');
assert.deepEqual(aceStepRequestBody(track), {
  prompt: 'techno', lyrics: '[Instrumental]', audio_format: 'wav', batch_size: 1, bpm: 128, audio_duration: 75,
});
const song = validateMusicRequest({ provider: 'acestep', prompt: 'pop', lyrics: '[Verse]\nhello', count: 1 });
assert.equal(aceStepRequestBody(song).lyrics, '[Verse]\nhello');
for (const [extra, message] of [
  [{ prompt: '' }, /prompt is required/],
  [{ bpm: 20 }, /bpm must be/],
  [{ bpm: 128.5 }, /bpm must be/],
  [{ durationSeconds: 5 }, /durationSeconds must be/],
  [{ count: 2 }, /mureka provider only/],
  [{ isInstrumental: false }, /vocals require lyrics/],
  [{ mode: 'cover' }, /mode must be t2m/],
] as const) {
  assert.throws(() => validateMusicRequest({ provider: 'acestep', prompt: 'x', ...extra }), message);
}
assert.throws(() => validateMusicRequest({ provider: 'atlas', prompt: 'x', bpm: 128 }), /acestep provider only/);

// ── only this computer is allowed ──
assert.equal(aceStepBaseUrl('http://localhost:8001/'), 'http://localhost:8001');
assert.equal(aceStepBaseUrl('http://[::1]:8001'), 'http://[::1]:8001');
for (const address of ['http://192.168.1.5:8001', 'https://api.acemusic.ai', 'http://127.0.0.1.evil.test', 'nope']) {
  assert.throws(() => aceStepBaseUrl(address), /ACE-Step/);
}
const local = 'http://127.0.0.1:8001';
const outcome = (status: number, result: string) =>
  parseAceStepOutcome(local, { data: [{ task_id: 't', status, result }] }, 't');
assert.deepEqual(outcome(0, '[{"file":""}]'), { state: 'running' });
assert.deepEqual(outcome(0, '[]'), { state: 'unknown' }, 'a restarted server no longer knows the task');
assert.deepEqual(outcome(2, JSON.stringify([{ error: 'out of memory' }])), { state: 'failed', error: 'out of memory' });
assert.equal(outcome(2, 'plain text').state, 'failed');
assert.equal(outcome(1, '[{"file":""}]').state, 'failed');
assert.throws(() => outcome(1, '[{"file":"http://evil.test/v1/audio?path=x"}]'), /unexpected audio location/);

// ── submit, poll and download against a stand-in server ──
const seen: Record<string, unknown>[] = [];
let polls = 0;
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    if (req.url?.startsWith('/v1/audio')) {
      res.setHeader('Content-Type', 'audio/mpeg');
      res.end('audio-bytes');
      return;
    }
    if (req.url === '/health') {
      res.end('ok');
      return;
    }
    seen.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
    polls += req.url === '/query_result' ? 1 : 0;
    const data = req.url === '/release_task'
      ? { task_id: 'task-1', status: 'queued' }
      : [{ task_id: 'task-1', status: polls > 1 ? 1 : 0, result: polls > 1 ? '[{"file":"/v1/audio?path=%2Ftmp%2Fa.mp3"}]' : '[{"file":""}]' }];
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ data, code: 200, error: null }));
  });
});
await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const options = { acestepBaseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } as MusicOptions;
const noLauncher = new AceStepProcess({ launcher: () => null });
const accepted: string[] = [];
const [url] = await generateAceStepMusic(options, track, async (id) => { accepted.push(id); }, undefined, noLauncher);
assert.deepEqual(accepted, ['task-1']);
assert.equal(seen[0]?.bpm, 128);
assert.equal(await (await fetchAceStepResult(options, url!, noLauncher)).text(), 'audio-bytes');

const before = seen.length;
await generateAceStepMusic(options, track, async () => assert.fail('a resumed job must not resubmit'), 'task-1', noLauncher);
assert.deepEqual(seen[before], { task_id_list: ['task-1'] });

server.closeAllConnections();
await new Promise((resolve) => { server.close(resolve); });
await assert.rejects(
  generateAceStepMusic(options, track, async () => undefined, undefined, noLauncher),
  /set up but not running .* Start it/,
);
console.log('✓ ACE-Step local music provider');
