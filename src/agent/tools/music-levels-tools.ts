export { MUSIC_LEVELS_TOOL_SCHEMAS, MUSIC_LEVELS_TOOL_NAMES } from './schemas/music-levels-tools';
import type { AgentContext } from '../context';
import { decodeAudioSource } from '../../audio/intelligence/audioDecode';
import {
  encodeMusicLevels, measureMusicLevels, MUSIC_LEVELS_PROP, type MusicSource,
} from '../../audio/musicLevels';
import { audibleTranscriptSegments } from '../../editor/audioTranscriptGuard';
import { clipFadeFactor } from '../../editor/clipFade';
import { volumeAtFrame } from '../../editor/keyframes';
import { sourceFrameAt } from '../../editor/sourceLimit';
import type { TimelineItem } from '../../editor/types';
import { itemEditOpts, itemWindow, keptSegments } from '../../transcript/edit';
import { hasOperationalTranscript } from '../../transcript/types';

// sync_graphic_to_music - measure the music under a motion graphic and store the
// band levels on it (src/audio/musicLevels.ts). Reuses updateItemProps, so one undo
// removes it.

type Args = Record<string, unknown>;

const SAMPLE_RATE = 44_100;

/** Source frame an audible clip plays at a clip-local frame, or null where words were cut out. */
function sourceFrameLookup(
  item: TimelineItem,
  fps: number,
  sourceDurationInFrames: number | undefined,
): (localFrame: number) => number | null {
  // Same segment choice as AudioClip in TimelineMediaLayer.
  const segments = item.kind === 'audio' && hasOperationalTranscript(item)
    ? audibleTranscriptSegments(keptSegments(item.transcript, new Set(item.deletedWordIdx ?? []), fps, item.startFrame, {
      ...itemEditOpts(item),
      window: itemWindow(item),
    }), {
      durationInFrames: item.durationInFrames,
      deletedWordCount: item.deletedWordIdx?.length ?? 0,
      sourceDurationInFrames,
    })
    : null;
  if (!segments) return (localFrame) => sourceFrameAt(item, localFrame);
  return (localFrame) => {
    const frame = item.startFrame + localFrame;
    const segment = segments.find((s) => frame >= s.fromFrame && frame < s.fromFrame + s.durFrames);
    return segment ? segment.srcStartFrame + frame - segment.fromFrame : null;
  };
}

export async function execMusicLevelsTool(name: string, args: Args, ctx: AgentContext): Promise<unknown> {
  if (name !== 'sync_graphic_to_music') return { error: `unknown tool ${name}` };
  return syncGraphicToMusic(args, ctx, decodeAudioSource);
}

/** The tool itself, with decoding passed in because it needs a browser. */
export async function syncGraphicToMusic(
  args: Args,
  ctx: AgentContext,
  decode: (src: string, sampleRate: number) => Promise<Float32Array>,
): Promise<unknown> {
  const find = (id: string) => ctx.getState().items.find((it) => it.id === id || it.id.startsWith(id));

  const graphicRef = String(args.graphicItemId ?? '').trim();
  const graphicId = graphicRef ? find(graphicRef)?.id : undefined;
  const musicRefs = (Array.isArray(args.musicItemIds) ? args.musicItemIds : [])
    .map((id) => String(id).trim()).filter(Boolean);
  if (!graphicId) return { error: `no motion-graphic clip ${graphicRef}` };
  if (!musicRefs.length) return { error: 'musicItemIds needs at least one audio or video clip on the timeline' };
  if (!find(graphicId)?.code?.includes(MUSIC_LEVELS_PROP)) {
    return { error: `clip ${graphicId} does not read ${MUSIC_LEVELS_PROP}, so it cannot follow the music. Recreate it from code that does.` };
  }

  const music = new Map<string, string>();
  for (const ref of musicRefs) {
    const item = find(ref);
    if (!item || (item.kind !== 'audio' && item.kind !== 'video')) return { error: `no audio or video clip ${ref}` };
    if (!item.src) return { error: `clip ${item.id} has no media source` };
    music.set(item.id, item.src);
  }

  try {
    const decoded = new Map<string, Float32Array>();
    for (const src of new Set(music.values())) decoded.set(src, await decode(src, SAMPLE_RATE));

    // Decoding takes a while; use the timeline as it is now, not as it was.
    const { fps } = ctx.getState();
    const graphic = find(graphicId);
    if (!graphic) return { error: `clip ${graphicId} was removed while the music was being measured` };
    // A split piece plays a window of the whole design, and its code sees design time.
    const designFrames = graphic.designDurationInFrames ?? graphic.durationInFrames;
    const designStart = graphic.startFrame - (graphic.designDurationInFrames ? graphic.srcInFrame ?? 0 : 0);

    const sources: MusicSource[] = [];
    for (const [id, src] of music) {
      const item = find(id);
      if (!item || item.src !== src) return { error: `clip ${id} changed while it was being measured; try again` };
      const asset = ctx.getDoc().assets.find((a) => (item.sourceAssetId ? a.id === item.sourceAssetId : a.src === src));
      const sourceFrame = sourceFrameLookup(item, fps, asset?.durationInFrames);
      sources.push({
        samples: decoded.get(src)!,
        sampleRate: SAMPLE_RATE,
        at: (seconds) => {
          const localFrame = designStart + seconds * fps - item.startFrame;
          if (localFrame < 0 || localFrame >= item.durationInFrames) return null;
          const frame = sourceFrame(localFrame);
          if (frame === null) return null;
          return {
            sourceSeconds: frame / fps,
            gain: volumeAtFrame(item, localFrame)
              * clipFadeFactor(localFrame, item.durationInFrames, item.fadeInFrames, item.fadeOutFrames),
          };
        },
      });
    }

    const levels = measureMusicLevels(sources, designFrames / fps);
    if (!levels) return { error: 'those clips make no sound while the graphic is on screen; check their position and volume' };
    ctx.commands.updateItemProps(graphic.id, { [MUSIC_LEVELS_PROP]: encodeMusicLevels(levels) });
    return {
      ok: true,
      graphicItemId: graphic.id,
      musicItemIds: [...music.keys()],
      bands: levels.bands,
      levelsPerSecond: levels.rate,
      note: 'Call again after changing the music clips or moving the graphic.',
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
