// Draws one clip into a transition's 2D staging canvas the way the CSS layers
// show it outside the transition. A transition hides those layers, so a scale,
// pan, zoom, crop or filter missing here makes the clip jump for its length.
import { backgroundFillAppearanceFor, backgroundFillFilter } from '../editor/backgroundFill';
import { appearanceAt, clipTransformAt } from '../editor/clipFade';
import { flexCropRect, hasFlexCrop } from '../editor/flexCrop';
import type { AspectFit, TimelineItem } from '../editor/types';
import { zoomAt } from '../editor/zoom';
import { sourceSize } from './capturedFrame';

/** What a staging canvas draws: a live element, or a render's captured frame. */
export type InputSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

function drawPlaced(ctx: CanvasRenderingContext2D, el: InputSource, fit: AspectFit, overscan = 1): void {
  const source = sourceSize(el);
  if (!source.width || !source.height) return;
  const scale = (fit === 'cover'
    ? Math.max(ctx.canvas.width / source.width, ctx.canvas.height / source.height)
    : Math.min(ctx.canvas.width / source.width, ctx.canvas.height / source.height)) * overscan;
  const width = source.width * scale;
  const height = source.height * scale;
  ctx.drawImage(el, (ctx.canvas.width - width) / 2, (ctx.canvas.height - height) / 2, width, height);
}

/** Same order as ClipWrapper: clip transform, then crop, then builtin:zoom. */
export function applyClipGeometry(ctx: CanvasRenderingContext2D, item: TimelineItem, frame: number): void {
  const { width, height } = ctx.canvas;
  const values = clipTransformAt(item, frame);
  if (values) {
    ctx.translate(width / 2 + (values.x / 100) * width, height / 2 + (values.y / 100) * height);
    ctx.rotate((values.rotation * Math.PI) / 180);
    ctx.scale(values.scaleX, values.scaleY);
    ctx.translate(-width / 2, -height / 2);
  }
  const crop = item.transform?.crop;
  if (hasFlexCrop(crop)) {
    const rect = flexCropRect(crop, width, height);
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
  }
  if (item.zoom) {
    const zoom = zoomAt(item.zoom, frame, item.durationInFrames);
    ctx.translate(zoom.focalX * width, zoom.focalY * height);
    ctx.scale(zoom.magnification, zoom.magnification);
    ctx.translate(-zoom.focalX * width, -zoom.focalY * height);
  }
}

export function drawMediaFrame(
  ctx: CanvasRenderingContext2D,
  el: InputSource,
  fit: AspectFit,
  item: TimelineItem,
  frame: number,
  backgroundFill: boolean,
  opacity: number,
): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  ctx.globalAlpha = opacity;
  if (backgroundFill) {
    const background = backgroundFillAppearanceFor(item, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.filter = backgroundFillFilter(background, item.filters);
    drawPlaced(ctx, el, 'cover', background.overscanScale);
    ctx.restore();
  }
  const { filter } = appearanceAt(item, frame, false).foregroundStyle;
  if (typeof filter === 'string') ctx.filter = filter;
  applyClipGeometry(ctx, item, frame);
  drawPlaced(ctx, el, backgroundFill ? 'contain' : fit);
  ctx.restore();
}
