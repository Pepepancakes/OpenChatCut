import { sampleKeyframes } from './keyframes';
import type { KeyframeProp, TimelineItem } from './types';
import { flexCropClipPath, hasFlexCrop } from './flexCrop';

/** Fade multiplier at a Sequence-relative frame. */
export function clipFadeFactor(
  frame: number,
  durationInFrames: number,
  fadeInFrames = 0,
  fadeOutFrames = 0,
): number {
  let factor = 1;
  if (fadeInFrames > 0) factor = Math.min(factor, frame / fadeInFrames);
  if (fadeOutFrames > 0) factor = Math.min(factor, (durationInFrames - frame) / fadeOutFrames);
  return Math.max(0, Math.min(1, factor));
}

/** Visual opacity shared by the foreground and any full-canvas companion layer. */
export function clipOpacityAt(item: TimelineItem, frame: number, hidden = false): number {
  const opacityKeyframes = item.keyframes?.opacity;
  const opacity = opacityKeyframes?.length
    ? sampleKeyframes(opacityKeyframes, frame)
    : item.transform?.opacity ?? 1;
  const visibleOpacity = hidden ? 0 : Math.max(0, Math.min(1, opacity));
  return clipFadeFactor(frame, item.durationInFrames, item.fadeInFrames, item.fadeOutFrames) * visibleOpacity;
}

export interface ClipTransformValues {
  /** Percent of the canvas. */
  x: number;
  y: number;
  /** Degrees. */
  rotation: number;
  scaleX: number;
  scaleY: number;
}

/** Keyframed position/rotation/scale at a clip-local frame, or null when the
 *  clip has none. Shared by the CSS layers and the canvas-drawn transitions. */
export function clipTransformAt(item: TimelineItem, frame: number): ClipTransformValues | null {
  const keyframeValue = (prop: KeyframeProp): number | undefined => {
    const values = item.keyframes?.[prop];
    return values?.length ? sampleKeyframes(values, frame) : undefined;
  };
  const transform = item.transform;
  const scale = keyframeValue('scale');
  const animated = (['x', 'y', 'rotation', 'scale', 'scaleX', 'scaleY'] as const)
    .some((prop) => item.keyframes?.[prop]?.length);
  if (!transform && !animated) return null;
  return {
    x: keyframeValue('x') ?? transform?.x ?? 0,
    y: keyframeValue('y') ?? transform?.y ?? 0,
    rotation: keyframeValue('rotation') ?? transform?.rotation ?? 0,
    scaleX: keyframeValue('scaleX') ?? transform?.scaleX ?? scale ?? transform?.scale ?? 1,
    scaleY: keyframeValue('scaleY') ?? transform?.scaleY ?? scale ?? transform?.scale ?? 1,
  };
}

export interface ClipAppearance {
  opacity: number;
  borderRadius: number;
  foregroundStyle: import('react').CSSProperties;
}

/** Per-frame clip appearance (opacity/border/transform/crop/filters) shared by
 *  the clip wrapper and the shared-visual video group. */
export function appearanceAt(
  item: import('./types').TimelineItem,
  frame: number,
  hiddenByCaptions: boolean,
  canvas: { width: number; height: number } = { width: 0, height: 0 },
): ClipAppearance {
  const transform = item.transform;
  const values = clipTransformAt(item, frame);
  const cssTransform = values
    ? `translate(${values.x}%, ${values.y}%) rotate(${values.rotation}deg) scale(${values.scaleX}, ${values.scaleY})`
    : undefined;
  const radiusKeyframes = item.keyframes?.borderRadius;
  const borderRadius = radiusKeyframes?.length ? sampleKeyframes(radiusKeyframes, frame) : transform?.borderRadius ?? 0;
  const crop = transform?.crop;
  const clipPath = hasFlexCrop(crop) ? flexCropClipPath(crop, canvas.width, canvas.height) : undefined;
  const opacity = clipOpacityAt(item, frame, hiddenByCaptions);
  const filters = item.filters;
  return {
    opacity,
    borderRadius: Math.max(0, borderRadius),
    foregroundStyle: {
      transform: cssTransform,
      transformOrigin: '50% 50%',
      transformBox: 'border-box',
      filter: filters
        ? `brightness(${filters.brightness ?? 1}) contrast(${filters.contrast ?? 1}) saturate(${filters.saturate ?? 1}) blur(${filters.blur ?? 0}px)`
        : undefined,
      clipPath,
    },
  };
}
