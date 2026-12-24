export { FOOTAGE_TOOL_SCHEMAS, FOOTAGE_TOOL_NAMES } from './schemas/footage-tools';
import type { AgentContext } from '../context';
import type { MediaAsset } from '../../editor/types';
import { loadFaceFinder, type FoundFace } from '../../footage/faces';
import { findRepeats, momentScore, type Moment } from '../../footage/scan';

// scan_footage - rank the moments of every video and photo in the pool, so that only the
// promising ones need looking at. The server measures (server/plugins/footage-scan.ts),
// this side finds faces, ranks, and spreads a large folder over several calls.

type Args = Record<string, unknown>;

/** Stop starting new files after this long, well inside an external agent's call limit. */
const CALL_BUDGET_MS = 75_000;
const PARALLEL_FILES = 2;

export interface ScannedMoment extends Moment {
  /** Null when face finding is unavailable here. */
  faces: { framesWithFace: number; framesChecked: number; most: number; largest: FoundFace | null } | null;
}

export interface ScannedFile {
  durationSeconds?: number;
  hasSound?: boolean;
  moments: ScannedMoment[];
}

export type ScanFile = (asset: MediaAsset, momentSeconds: number, perClip: number) => Promise<ScannedFile>;

const whole = (value: unknown, fallback: number, low: number, high: number): number => {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(low, Math.min(high, Math.round(number))) : fallback;
};
const tenth = (value: number): number => Math.round(value * 10) / 10;
const hundredth = (value: number): number => Math.round(value * 100) / 100;

async function findFaces(asset: MediaAsset, moment: Moment): Promise<ScannedMoment['faces']> {
  const find = await loadFaceFinder().catch(() => null);
  if (!find) return null;
  const span = moment.endSeconds - moment.startSeconds;
  const times = asset.kind === 'image' ? [0] : [0.15, 0.5, 0.85].map((part) => moment.startSeconds + span * part);
  const seen: FoundFace[][] = [];
  for (const seconds of times) {
    const faces = await find(`/api/scan-footage/frame?src=${encodeURIComponent(asset.src)}&seconds=${seconds.toFixed(2)}`)
      .catch(() => null);
    if (faces) seen.push(faces);
  }
  if (!seen.length) return null;
  return {
    framesWithFace: seen.filter((faces) => faces.length).length,
    framesChecked: seen.length,
    most: Math.max(...seen.map((faces) => faces.length)),
    largest: seen.map((faces) => faces[0]).filter((face) => face !== undefined)
      .sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? null,
  };
}

const scanFile: ScanFile = async (asset, momentSeconds, perClip) => {
  const response = await fetch('/api/scan-footage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ src: asset.src, kind: asset.kind, momentSeconds, perClip }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    error?: string; durationSeconds?: number; hasSound?: boolean; moments?: Moment[];
  };
  if (!response.ok || !body.moments) throw new Error(body.error ?? `scan failed (${response.status})`);
  const moments: ScannedMoment[] = [];
  for (const moment of body.moments) moments.push({ ...moment, faces: await findFaces(asset, moment) });
  return { durationSeconds: body.durationSeconds, hasSound: body.hasSound, moments };
};

type Scanned = ScannedFile | { error: string };
const finished = new Map<string, Scanned>();
const FINISHED_LIMIT = 3000;

export async function execFootageTool(name: string, args: Args, ctx: AgentContext): Promise<unknown> {
  if (name !== 'scan_footage') return { error: `unknown tool ${name}` };
  return scanFootage(args, ctx, scanFile);
}

/** The tool itself, with the per-file work passed in because it needs the app's server. */
export async function scanFootage(
  args: Args, ctx: AgentContext, scan: ScanFile, budgetMs = CALL_BUDGET_MS,
): Promise<unknown> {
  const pool = ctx.getDoc().assets.filter((asset) => asset.kind === 'video' || asset.kind === 'image');
  let assets = pool;
  if (args.assetIds !== undefined) {
    if (!Array.isArray(args.assetIds) || !args.assetIds.length) return { error: 'assetIds must list at least one asset, or be left out' };
    const chosen = new Set<MediaAsset>();
    for (const ref of args.assetIds.map((id) => String(id).trim())) {
      const matches = ref ? pool.filter((asset) => asset.id === ref || asset.id.startsWith(ref)) : [];
      const match = matches.find((asset) => asset.id === ref) ?? (matches.length === 1 ? matches[0] : undefined);
      if (!match) return { error: `${matches.length ? 'more than one' : 'no'} video or photo matches ${ref || '(empty id)'}` };
      chosen.add(match);
    }
    assets = [...chosen];
  }
  if (!assets.length) return { error: 'the media pool has no videos or photos; import a folder first' };

  const momentSeconds = Math.max(1, Math.min(15, Number(args.momentSeconds ?? 3) || 3));
  const perClip = whole(args.perClip, 2, 1, 6);
  const keyOf = (asset: MediaAsset): string => [asset.id, asset.src, asset.sourceRevision ?? '', momentSeconds, perClip].join('\n');

  const deadline = Date.now() + budgetMs;
  const waiting = assets.filter((asset) => !finished.has(keyOf(asset)));
  const worker = async (first: boolean): Promise<void> => {
    // One file always runs, so repeated calls get there however slow the computer is.
    for (let go = first; go || Date.now() < deadline; go = false) {
      const asset = waiting.shift();
      if (!asset) return;
      const result: Scanned = await scan(asset, momentSeconds, perClip)
        .catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
      if (finished.size >= FINISHED_LIMIT) finished.delete(finished.keys().next().value!);
      finished.set(keyOf(asset), result);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_FILES }, (_, i) => worker(i === 0)));

  if (waiting.length) {
    return {
      done: false, scanned: assets.length - waiting.length, total: assets.length,
      note: 'Still scanning. Call scan_footage again with the same arguments.',
    };
  }

  const failed: { assetId: string; name: string; error: string }[] = [];
  const all: { asset: MediaAsset; file: ScannedFile; moment: ScannedMoment; score: number }[] = [];
  for (const asset of assets) {
    const file = finished.get(keyOf(asset));
    if (!file || 'error' in file) {
      failed.push({ assetId: asset.id, name: asset.name, error: file?.error ?? 'not scanned' });
      // A failure may be a file that was offline; try it again next time.
      finished.delete(keyOf(asset));
      continue;
    }
    for (const moment of file.moments) {
      const hasFace = moment.faces ? moment.faces.framesWithFace > 0 : undefined;
      all.push({ asset, file, moment, score: momentScore(moment, asset.kind === 'image', hasFace) });
    }
  }
  all.sort((a, b) => b.score - a.score);
  const repeats = findRepeats(all.map(({ asset, moment }) => ({ hash: moment.hash, kind: asset.kind })));
  const { fps } = ctx.getState();
  const offset = whole(args.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = whole(args.limit, 40, 1, 100);
  const page = all.slice(offset, offset + limit);
  const faceFinding = all.some((entry) => entry.moment.faces);

  return {
    done: true,
    files: assets.length,
    momentCount: all.length,
    ...(offset + limit < all.length ? { nextOffset: offset + limit } : {}),
    ...(faceFinding || !all.length ? {} : { note: 'Face finding was not available, so check every picture for faces yourself.' }),
    moments: page.map(({ asset, file, moment, score }, index) => {
      const repeat = repeats[offset + index];
      const isPhoto = asset.kind === 'image';
      const faces = moment.faces;
      return {
        rank: offset + index + 1,
        assetId: asset.id,
        name: asset.name,
        kind: isPhoto ? 'photo' : 'video',
        score,
        ...(isPhoto ? {} : {
          startSeconds: hundredth(moment.startSeconds),
          endSeconds: hundredth(moment.endSeconds),
          peakSeconds: hundredth(moment.peakSeconds),
          sourceStartFrame: Math.round(moment.startSeconds * fps),
          sourceDurationInFrames: Math.max(1, Math.round((moment.endSeconds - moment.startSeconds) * fps)),
          clipSeconds: tenth(file.durationSeconds ?? 0),
          action: moment.action,
          steady: moment.steady,
          sound: file.hasSound ? moment.sound : 'no sound track',
        }),
        sharp: moment.sharp,
        light: moment.light,
        ...(faces ? {
          faces: faces.largest ? {
            seen: `${faces.framesWithFace} of ${faces.framesChecked} frames`,
            most: faces.most,
            // Centre and height of the largest face, 0..1 of the picture.
            largest: {
              x: hundredth(faces.largest.x + faces.largest.w / 2),
              y: hundredth(faces.largest.y + faces.largest.h / 2),
              height: hundredth(faces.largest.h),
            },
          } : 'none found',
        } : {}),
        ...(moment.flags.length ? { flags: moment.flags } : {}),
        // Two moments of one clip often share a background; that is not a repeat.
        ...(repeat === undefined || all[repeat]!.asset.id === asset.id ? {} : { sameAs: { rank: repeat + 1, name: all[repeat]!.asset.name } }),
      };
    }),
    ...(failed.length ? { failed } : {}),
  };
}
