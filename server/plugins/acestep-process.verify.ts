import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AceStepProcess, readAceStepLauncher, type AceStepLauncher } from './acestep-process.ts';

const dir = mkdtempSync(join(tmpdir(), 'occ-acestep-'));
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
const freePort = () => new Promise<number>((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => resolve(port));
  });
});
const alive = async (url: string) => fetch(`${url}/health`).then((r) => r.ok, () => false);
async function untilDown(url: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (!await alive(url)) return;
    await wait(100);
  }
  assert.fail('server is still running');
}

try {
  // ── the start file ──
  const file = join(dir, 'acestep.json');
  assert.equal(readAceStepLauncher(file), null, 'no file means the user starts ACE-Step themselves');
  writeFileSync(file, '\uFEFF{"command":["python","-u"],"cwd":"C:\\\\music","env":{"A":"1"}}');
  assert.deepEqual(readAceStepLauncher(file), { command: ['python', '-u'], cwd: 'C:\\music', env: { A: '1' } });
  for (const bad of ['{', 'null', '{}', '{"command":"python"}', '{"command":[]}', '{"command":["a"],"env":{"A":1}}']) {
    writeFileSync(file, bad);
    assert.throws(() => readAceStepLauncher(file), /start file is invalid/);
  }

  // The stand-in runs behind a parent process, like python.exe in a Windows venv.
  const starts = join(dir, 'starts');
  writeFileSync(starts, '');
  const inner = join(dir, 'server.mjs');
  writeFileSync(inner, `import { createServer } from 'node:http'; import { appendFileSync } from 'node:fs';
appendFileSync(process.env.STARTS, 'x');
setTimeout(() => createServer((q, r) => r.end('ok')).listen(Number(process.env.PORT), '127.0.0.1'), 300);`);
  const outer = join(dir, 'outer.mjs');
  writeFileSync(outer, `import { spawn } from 'node:child_process';
spawn(process.execPath, [${JSON.stringify(inner)}], { stdio: 'inherit' });`);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const launcher: AceStepLauncher = { command: [process.execPath, outer], env: { PORT: String(port), STARTS: starts } };

  // ── starts once for simultaneous requests, stays up between them, then stops ──
  const managed = new AceStepProcess({ launcher: () => launcher, idleStopMs: 400 });
  assert.deepEqual(await Promise.all([
    managed.use(url, () => alive(url)),
    managed.use(url, async () => { await wait(700); return alive(url); }),
  ]), [true, true]);
  assert.equal(await managed.use(url, () => alive(url)), true);
  assert.equal(readFileSync(starts, 'utf8'), 'x', 'one server serves every request');
  await untilDown(url);
  await assert.rejects(managed.use(url, async () => { throw new Error('job failed'); }), /job failed/);
  await untilDown(url);

  // ── a server the user started is used but never stopped ──
  const users = new AceStepProcess({ launcher: () => launcher, idleStopMs: 60_000 });
  await users.use(url, async () => undefined);
  const guest = new AceStepProcess({ launcher: () => assert.fail('must not start a second server'), idleStopMs: 10 });
  await guest.use(url, async () => undefined);
  guest.stop();
  await wait(100);
  assert.equal(await alive(url), true);
  users.stop();
  await untilDown(url);

  // ── failures say why ──
  const failing = (command: string[], startupDeadlineMs?: number) =>
    new AceStepProcess({ launcher: () => ({ command }), startupDeadlineMs }).use(url, async () => assert.fail('must not run'));
  await assert.rejects(failing([process.execPath, '-e', 'console.error("no GPU found"); process.exit(3)']), /code 3.*no GPU found/s);
  await assert.rejects(failing([join(dir, 'missing')]), /could not start: .*ENOENT/);
  await assert.rejects(failing([process.execPath, '-e', 'setInterval(() => {}, 1000)'], 300), /took too long/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('✓ ACE-Step starts on demand and stops when idle');
