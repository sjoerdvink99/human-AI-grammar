// tool_1 primitives: deterministic raster operations used by the rendering and composition application.

import { STAGE_H, STAGE_W, type Rect } from '../../shared/types';

export const MAGENTA = '#ff00ff';

export function makeCanvas(w = STAGE_W, h = STAGE_H): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('could not load image'));
    img.src = src;
  });
}

/** Rasterizes an SVG string (the visual output of the image models) to a canvas of the given size. */
export async function svgToCanvas(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const img = await loadImage(url);
  const [c, ctx] = makeCanvas(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return c;
}

export const toPng = (c: HTMLCanvasElement) => c.toDataURL('image/png');
export const toJpeg = (c: HTMLCanvasElement, q = 0.85) => c.toDataURL('image/jpeg', q);

export const px = (r: Rect, W = STAGE_W, H = STAGE_H) => ({ x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H });

/** A soft-edged rectangular alpha mask (feathered on all sides). */
export function featheredRectMask(r: { x: number; y: number; w: number; h: number }, feather: number, W = STAGE_W, H = STAGE_H): HTMLCanvasElement {
  const [m, ctx] = makeCanvas(W, H);
  const f = Math.min(feather, r.w / 4, r.h / 4);
  ctx.filter = `blur(${f / 2}px)`;
  ctx.fillStyle = '#fff';
  ctx.fillRect(r.x + f / 2, r.y + f / 2, r.w - f, r.h - f);
  ctx.filter = 'none';
  return m;
}

/** Draws `layer` onto `ctx` only where `mask` is opaque. */
export function drawMasked(ctx: CanvasRenderingContext2D, layer: CanvasImageSource, mask: HTMLCanvasElement) {
  const [t, tctx] = makeCanvas(mask.width, mask.height);
  tctx.drawImage(layer, 0, 0, mask.width, mask.height);
  tctx.globalCompositeOperation = 'destination-in';
  tctx.drawImage(mask, 0, 0);
  ctx.drawImage(t, 0, 0);
}

/** Pastes a generated patch into a region with feathered edges (used for process 5 region edits). */
export async function pastePatch(base: HTMLCanvasElement, patch: HTMLCanvasElement, r: { x: number; y: number; w: number; h: number }, feather = 14): Promise<HTMLCanvasElement> {
  const [out, ctx] = makeCanvas(base.width, base.height);
  ctx.drawImage(base, 0, 0);
  const [layer, lctx] = makeCanvas(base.width, base.height);
  lctx.drawImage(patch, r.x, r.y, r.w, r.h);
  // Feather only inward so the patch never bleeds outside the selected region.
  drawMasked(ctx, layer, featheredRectMask(r, feather, base.width, base.height));
  return out;
}

export async function imageToCanvas(src: string, w = STAGE_W, h = STAGE_H): Promise<HTMLCanvasElement> {
  const img = await loadImage(src);
  const [c, ctx] = makeCanvas(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return c;
}

/** Cover-fit an image into a w×h canvas (used for uploaded images). */
export function coverFit(img: HTMLImageElement | HTMLCanvasElement, w = STAGE_W, h = STAGE_H): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(w, h);
  const iw = img.width, ih = img.height;
  const s = Math.max(w / iw, h / ih);
  ctx.drawImage(img, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
  return c;
}
