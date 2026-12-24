// Face finding for scan_footage, in the browser with the bundled MediaPipe model.
import { getMediaPipeRuntime } from '../geometry/mediapipe';
import type { GeomRect } from '../geometry/geometry-math';

export type FoundFace = GeomRect & { score: number };

const overlap = (a: GeomRect, b: GeomRect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

/** Drops repeats of one face seen in several overlapping tiles; largest first. */
export function mergeFaces(faces: readonly FoundFace[]): FoundFace[] {
  const kept: FoundFace[] = [];
  for (const face of [...faces].sort((a, b) => b.score - a.score)) {
    if (!kept.some((other) => overlap(face, other) > 0.4)) kept.push(face);
  }
  return kept.sort((a, b) => b.w * b.h - a.w * a.h);
}

/**
 * The whole picture, then overlapping squares of half its long edge. The model shrinks
 * its input to 128 px, so a child across the room only shows up in a closer crop.
 */
export function faceTiles(width: number, height: number): { x: number; y: number; w: number; h: number }[] {
  const size = Math.min(width, height, Math.round(Math.max(width, height) / 2));
  const starts = (length: number): number[] => {
    const count = Math.max(1, Math.ceil((length - size) / (size * 0.67)) + 1);
    return Array.from({ length: count }, (_, i) => (count === 1 ? 0 : Math.round((i * (length - size)) / (count - 1))));
  };
  return [
    { x: 0, y: 0, w: width, h: height },
    ...starts(height).flatMap((y) => starts(width).map((x) => ({ x, y, w: size, h: size }))),
  ];
}

/** Returns a face finder for picture URLs, or null when the model cannot load here. */
export async function loadFaceFinder(): Promise<((url: string) => Promise<FoundFace[] | null>) | null> {
  if (typeof document === 'undefined') return null;
  const detect = (await getMediaPipeRuntime())?.faces;
  if (!detect) return null;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  return async (url) => {
    const response = await fetch(url);
    if (!response.ok) return null;
    const picture = await createImageBitmap(await response.blob());
    try {
      const found: FoundFace[] = [];
      for (const [index, tile] of faceTiles(picture.width, picture.height).entries()) {
        canvas.width = tile.w;
        canvas.height = tile.h;
        context.drawImage(picture, tile.x, tile.y, tile.w, tile.h, 0, 0, tile.w, tile.h);
        for (const face of detect(canvas)) {
          // Close crops of patterned things look like faces more often.
          if (face.score < (index === 0 ? 0.5 : 0.65)) continue;
          found.push({
            x: (tile.x + face.x * tile.w) / picture.width,
            y: (tile.y + face.y * tile.h) / picture.height,
            w: (face.w * tile.w) / picture.width,
            h: (face.h * tile.h) / picture.height,
            score: face.score,
          });
        }
      }
      return mergeFaces(found);
    } finally {
      picture.close();
    }
  };
}
