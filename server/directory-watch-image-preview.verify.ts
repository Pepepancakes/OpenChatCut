// Oversized still images get a downscaled preview on import so the preview
// player and still renderer never decode full phone-camera resolutions.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  downscaleDirectoryImage,
  IMPORT_IMAGE_MAX_LONG_SIDE,
  imagePreviewName,
} from './directory-watch-import.ts';

const dir = await mkdtemp(join(tmpdir(), 'occ-image-preview-'));
try {
  const signal = new AbortController().signal;
  // Imports reference the user's own files, so copies must land in the upload
  // directory and never beside the source.
  const uploads = join(dir, 'uploads');
  await mkdir(uploads);
  const target = (storedName: string) => ({ directory: uploads, storedName });

  // A portrait phone photo larger than the cap gets a capped JPEG preview.
  const big = join(dir, 'big.jpg');
  await sharp({ create: { width: 3312, height: 5888, channels: 3, background: '#4a7' } }).jpeg().toFile(big);
  const preview = await downscaleDirectoryImage(big, target('id-1.jpg'), signal);
  assert.equal(preview, join(uploads, imagePreviewName('id-1.jpg', false)));
  const previewMeta = await sharp(preview!).metadata();
  assert.equal(previewMeta.height, IMPORT_IMAGE_MAX_LONG_SIDE, 'the long side is capped');
  assert.equal(previewMeta.width, Math.round(3312 * IMPORT_IMAGE_MAX_LONG_SIDE / 5888), 'the aspect ratio is kept');
  assert.ok((await stat(big)).size > 0, 'the original stays on disk');

  // Images already within the cap are published untouched.
  const small = join(dir, 'small.jpg');
  await sharp({ create: { width: 1080, height: 1920, channels: 3, background: '#fff' } }).jpeg().toFile(small);
  assert.equal(await downscaleDirectoryImage(small, target('id-2.jpg'), signal), null);

  // Transparency survives: alpha images get a PNG preview.
  const alpha = join(dir, 'logo.png');
  await sharp({ create: { width: 6000, height: 2000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png().toFile(alpha);
  const alphaPreview = await downscaleDirectoryImage(alpha, target('id-3.png'), signal);
  assert.equal(alphaPreview, join(uploads, imagePreviewName('id-3.png', true)));
  const alphaMeta = await sharp(alphaPreview!).metadata();
  assert.equal(alphaMeta.hasAlpha, true);
  assert.equal(alphaMeta.width, IMPORT_IMAGE_MAX_LONG_SIDE);

  // EXIF orientation is applied, so a rotated landscape sensor image previews upright.
  const rotated = join(dir, 'rotated.jpg');
  await sharp({ create: { width: 5888, height: 3312, channels: 3, background: '#123' } })
    .withMetadata({ orientation: 6 }).jpeg().toFile(rotated);
  const rotatedMeta = await sharp((await downscaleDirectoryImage(rotated, target('id-4.jpg'), signal))!).metadata();
  assert.equal(rotatedMeta.height, IMPORT_IMAGE_MAX_LONG_SIDE, 'orientation 6 renders portrait');

  // Below the cap, a sideways photo still needs an upright copy: probing the
  // source would report 4080x3072 for a photo that displays as 3072x4080.
  const phone = join(dir, 'phone.jpg');
  await sharp({ create: { width: 4080, height: 3072, channels: 3, background: '#321' } })
    .withMetadata({ orientation: 6 }).jpeg().toFile(phone);
  const phoneMeta = await sharp((await downscaleDirectoryImage(phone, target('id-5.jpg'), signal))!).metadata();
  assert.deepEqual([phoneMeta.width, phoneMeta.height], [3072, 4080], 'a sideways photo is published upright at full size');
  assert.equal(phoneMeta.orientation ?? 1, 1, 'the copy carries no leftover orientation');

  assert.deepEqual(
    (await readdir(dir)).sort(),
    ['big.jpg', 'logo.png', 'phone.jpg', 'rotated.jpg', 'small.jpg', 'uploads'],
    'nothing is written into the source folder',
  );

  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(downscaleDirectoryImage(big, target('id-6.jpg'), aborted.signal), /cancelled/);
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log('directory-watch-image-preview.verify: oversized or sideways stills get an upright copy in the upload directory');
