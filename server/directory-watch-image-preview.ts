// Working copies of still images for the directory importer, split out of
// directory-watch-import.ts to respect the 500-line source ceiling.
import { createRequire } from 'node:module';
import { basename, extname, join } from 'node:path';
import { DirectoryImportCancelledError } from './directory-watch-import.ts';

export const IMPORT_IMAGE_MAX_LONG_SIDE = 4096;

export function imagePreviewName(storedName: string, hasAlpha: boolean): string {
  return `${basename(storedName, extname(storedName))}.preview.${hasAlpha ? 'png' : 'jpg'}`;
}

/** The slice of sharp's API used for previews; sharp's own typings do not
 *  resolve under this project's module settings. */
interface SharpPipeline {
  metadata(): Promise<{ width?: number; height?: number; hasAlpha?: boolean; orientation?: number }>;
  rotate(): SharpPipeline;
  resize(options: {
    width: number;
    height: number;
    fit: 'inside';
    kernel: 'lanczos3';
    withoutEnlargement: boolean;
  }): SharpPipeline;
  png(): SharpPipeline;
  jpeg(options: { quality: number; mozjpeg: boolean }): SharpPipeline;
  toFile(path: string): Promise<unknown>;
}
type SharpFactory = (input: string, options: { failOn: 'none' }) => SharpPipeline;

function loadSharp(): SharpFactory {
  return createRequire(import.meta.url)('sharp') as SharpFactory;
}

/** Where the working copy goes. Imports are referenced in place, so the source
 *  path can be the user's own folder: never derive the output from it. */
export interface ImagePreviewTarget {
  readonly directory: string;
  readonly storedName: string;
}

/**
 * Write an upright, size-capped copy of a still into the upload directory, or
 * return null when the source is usable as it is. Photos stored sideways with
 * an EXIF orientation need a copy even below the cap: ffprobe reports their
 * sensor dimensions, and the renderer would stretch them into that shape.
 */
export async function downscaleDirectoryImage(
  sourcePath: string,
  target: ImagePreviewTarget,
  signal: AbortSignal,
): Promise<string | null> {
  if (signal.aborted) throw new DirectoryImportCancelledError();
  const sharp = loadSharp();
  const metadata = await sharp(sourcePath, { failOn: 'none' }).metadata();
  const longSide = Math.max(metadata.width ?? 0, metadata.height ?? 0);
  const upright = (metadata.orientation ?? 1) === 1;
  if (!longSide || (longSide <= IMPORT_IMAGE_MAX_LONG_SIDE && upright)) return null;
  const hasAlpha = metadata.hasAlpha === true;
  const outputPath = join(target.directory, imagePreviewName(target.storedName, hasAlpha));
  const pipeline = sharp(sourcePath, { failOn: 'none' })
    .rotate()
    .resize({
      width: IMPORT_IMAGE_MAX_LONG_SIDE,
      height: IMPORT_IMAGE_MAX_LONG_SIDE,
      fit: 'inside',
      kernel: 'lanczos3',
      withoutEnlargement: true,
    });
  await (hasAlpha ? pipeline.png() : pipeline.jpeg({ quality: 90, mozjpeg: true })).toFile(outputPath);
  if (signal.aborted) throw new DirectoryImportCancelledError();
  return outputPath;
}
