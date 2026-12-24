import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentLocalMediaDatedEntry } from '../shared/agent-local-media.ts';
import { isAgentLocalMediaRequest } from '../shared/agent-local-media.ts';
import { browseLocalMedia } from './agent-local-media.ts';
import { seedKeystore } from './keystore.ts';
import { ffmpegBin } from './media-binaries.ts';
import { dateFromExif, dateFromFileName, videoDatesFromTags } from './media-date.ts';
import { mediaYearOverview, sampleMonth } from './media-year.ts';

/** What this computer's clock showed at a UTC instant. */
function local(iso: string): string {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

// File names.
const named = (name: string) => dateFromFileName(`/x/${name}`)?.takenAt ?? null;
assert.equal(named('IMG_20260704_183012.jpg'), '2026-07-04T18:30:12');
assert.equal(named('PXL_20260704_183012345.mp4'), local('2026-07-04T18:30:12Z'), 'Pixel names are in UTC');
assert.equal(named('PXL_20260704_183012345.PORTRAIT.jpg'), local('2026-07-04T18:30:12Z'));
assert.equal(named('2026-07-04 18.30.12.jpg'), '2026-07-04T18:30:12');
assert.equal(named('WhatsApp Image 2026-07-04 at 18.30.12.jpeg'), '2026-07-04T18:30:12');
assert.deepEqual(dateFromFileName('IMG-20260704-WA0003.jpg'), { takenAt: '2026-07-04T00:00:00', hasTime: false });
for (const name of ['IMG_1234.JPG', 'IMG_20261304_183012.jpg', '20260231.jpg', '9920260704123.jpg', 'FB_IMG_1720112345678.jpg', '1080x1920.mp4']) {
  assert.equal(named(name), null, name);
}

// Video tags.
assert.deepEqual(videoDatesFromTags({
  creation_time: '2026-07-10T09:00:00.000000Z', 'com.apple.quicktime.creationdate': '2026-07-04T18:30:12-0500',
}), { original: '2026-07-04T18:30:12', container: local('2026-07-10T09:00:00Z') });
assert.deepEqual(videoDatesFromTags({ creation_time: '1970-01-01T00:00:00.000000Z' }), { original: null, container: null });

// Damaged EXIF never throws.
for (const block of [Buffer.alloc(0), Buffer.from('Exif\0\0II*\0'), Buffer.from('II*\0\xff\xff\xff\x7f', 'latin1')]) {
  assert.equal(dateFromExif(block), null);
}

// Sharing out the year.
function files(from: string, days: number, perDay: number, source: 'camera' | 'modified' = 'camera'): AgentLocalMediaDatedEntry[] {
  return Array.from({ length: days * perDay }, (_, index) => {
    const day = new Date(Date.parse(from) + Math.floor(index / perDay) * 86_400_000).toISOString().slice(0, 10);
    return { path: `${day}-${index}`, name: `${day}-${index}`, kind: 'image', takenAt: `${day}T12:00:00`, dateSource: source };
  });
}
const monthly = Array.from({ length: 12 }, (_, index) => files(`2026-${String(index + 1).padStart(2, '0')}-20`, 1, 5)).flat();
const trip = files('2026-07-02', 10, 60);
const overview = mediaYearOverview([...monthly, ...trip, ...files('2025-05-01', 1, 2), ...files('2026-03-05', 1, 400, 'modified')], 2026, 36);
assert.deepEqual(overview.months.map((month) => month.suggestedShots), Array(12).fill(3), 'a 600-photo trip does not take over the year');
assert.deepEqual(overview.months[6]!.occasions.map((occasion) => [occasion.from, occasion.to, occasion.files, occasion.suggestedShots]),
  [['2026-07-02', '2026-07-11', 600, 2], ['2026-07-20', '2026-07-20', 5, 1]], 'nor the month it was in');
assert.equal(overview.months[2]!.unsureFiles, 400);
assert.equal(overview.months[2]!.photos, 5, 'files dated only by modified time are kept apart');
assert.deepEqual(overview.filesPerYear, { 2025: 2, 2026: 660, unsure: 400 });

const july = [...trip, ...files('2026-07-20', 1, 5)];
const sample = sampleMonth(july, 12);
assert.equal(sample.length, 12);
assert.equal(new Set(sample.map((entry) => entry.path)).size, 12);
assert.equal(sample.filter((entry) => entry.takenAt > '2026-07-19').length, 5, 'a sample covers the small occasion too');
assert.ok(new Set(sample.map((entry) => entry.takenAt.slice(0, 10))).size >= 8, 'and most days of the trip');
assert.equal(sampleMonth(july, 5000).length, 605, 'asking for more than there is lists everything');
const weekends = mediaYearOverview(['04', '11', '18', '25'].flatMap((day, index) => files(`2026-04-${day}`, 1, index === 2 ? 50 : 4)), 2026, 1);
assert.deepEqual(weekends.months[3]!.occasions.map((occasion) => occasion.from), ['2026-04-18'], 'the fullest of equal occasions comes first');
assert.equal(weekends.months[3]!.occasionCount, 4);

const lopsided = mediaYearOverview([...files('2026-01-10', 1, 2), ...files('2026-08-01', 30, 10)], 2026, 20);
assert.deepEqual([lopsided.months[0]!.suggestedShots, lopsided.months[7]!.suggestedShots], [2, 18], 'quiet months free up shots');
const sparse = mediaYearOverview(files('2026-05-01', 1, 90), 2026, 20);
assert.equal(sparse.suggestedShots, 3, 'one day is not stretched over a whole video');
assert.equal(mediaYearOverview([], 2026).suggestedShots, 0);
const short = mediaYearOverview([...monthly, ...trip], 2026, 5);
assert.equal(short.suggestedShots, 5);
assert.ok(short.months[6]!.suggestedShots === 1, 'the fullest month is kept when there are fewer shots than months');

for (const request of [{ month: 3 }, { shots: 10 }, { year: 2026, month: 13 }, { year: '2026' }, { year: 2026, shots: 0 }]) {
  assert.equal(isAgentLocalMediaRequest(request), false, JSON.stringify(request));
}

// Real files, end to end.
const root = await realpath(await mkdtemp(join(tmpdir(), 'occ-media-date-')));
try {
  seedKeystore({ AGENT_IMPORT_ROOTS: '' });
  const sharp = createRequire(import.meta.url)('sharp');
  await mkdir(join(root, 'phone'));
  await sharp({ create: { width: 32, height: 32, channels: 3, background: 'red' } })
    .withExif({ IFD2: { DateTimeOriginal: '2026:02:14 09:05:00' } }).jpeg().toFile(join(root, 'phone', 'IMG_1.jpg'));
  await writeFile(join(root, 'IMG-20260214-WA0001.jpg'), 'not a real photo');
  await writeFile(join(root, 'song.mp3'), 'audio');
  await writeFile(join(root, 'unknown.png'), 'no date anywhere');
  await utimes(join(root, 'unknown.png'), new Date(2026, 1, 20), new Date(2026, 1, 20));
  const video = (name: string) => {
    const made = spawnSync(ffmpegBin(), ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=32x32:d=0.2', '-pix_fmt', 'yuv420p',
      '-metadata', 'creation_time=2026-02-16T12:00:00Z', join(root, name)], { encoding: 'utf8' });
    assert.equal(made.status, 0, made.stderr);
  };
  video('clip.mp4');
  video('PXL_20260215_120000000~2.mp4');
  const before = (await Promise.all((await readdir(root)).map((name) => stat(join(root, name))))).map((info) => info.mtimeMs);

  const february = await browseLocalMedia({ path: root, recursive: true, year: 2026, month: 2 });
  assert.deepEqual(february.entries.map((entry) => [entry.name, entry.takenAt, entry.dateSource]), [
    ['IMG-20260214-WA0001.jpg', '2026-02-14T00:00:00', 'filename'],
    ['IMG_1.jpg', '2026-02-14T09:05:00', 'camera'],
    ['PXL_20260215_120000000~2.mp4', local('2026-02-15T12:00:00Z'), 'filename'],
    ['clip.mp4', local('2026-02-16T12:00:00Z'), 'camera'],
    ['unknown.png', '2026-02-20T00:00:00', 'modified'],
  ]);
  const page = await browseLocalMedia({ path: root, recursive: true, year: 2026, month: 2, offset: 1, limit: 1 });
  assert.deepEqual([page.entries[0]?.name, page.nextOffset], ['IMG_1.jpg', 2]);
  const year = await browseLocalMedia({ path: root, recursive: true, year: 2026, shots: 6 });
  assert.deepEqual(year.entries, []);
  const { month, videos, photos, days, unsureFiles } = year.overview!.months[1]!;
  assert.deepEqual({ month, videos, photos, days, unsureFiles }, { month: 2, videos: 2, photos: 2, days: 3, unsureFiles: 1 });
  assert.equal((await browseLocalMedia({ path: root })).entries[0]?.takenAt, undefined, 'plain browsing reads no dates');

  const after = (await Promise.all((await readdir(root)).map((name) => stat(join(root, name))))).map((info) => info.mtimeMs);
  assert.deepEqual(after, before, 'originals are only read');
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log('media-date.verify: capture dates, year overview and month listing passed');
