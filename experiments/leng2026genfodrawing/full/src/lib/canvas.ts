// Canvas helpers shared by tool_2 and the stand-in models.
import { CANVAS_H, CANVAS_W, type Box, type Layout, type Point, type Stroke } from '../types.ts';
import type { Mask } from './segment.ts';

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load image'));
    img.src = src;
  });
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Downscale an uploaded photo to at most maxSide px (keeps processing fast). */
export async function normalizePhoto(dataUrl: string, maxSide = 900): Promise<string> {
  const img = await loadImage(dataUrl);
  const s = Math.min(1, maxSide / Math.max(img.width, img.height));
  const [c, ctx] = makeCanvas(Math.round(img.width * s), Math.round(img.height * s));
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}

/** Cut the masked object out of the photo, cropped to its bbox, transparent elsewhere. */
export async function cutout(photo: string, mask: Mask, bbox: { x: number; y: number; w: number; h: number }): Promise<string> {
  const img = await loadImage(photo);
  const [c, ctx] = makeCanvas(bbox.w, bbox.h);
  ctx.drawImage(img, -bbox.x, -bbox.y);
  const id = ctx.getImageData(0, 0, bbox.w, bbox.h);
  for (let y = 0; y < bbox.h; y++)
    for (let x = 0; x < bbox.w; x++) {
      if (!mask.data[(y + bbox.y) * mask.width + (x + bbox.x)]) id.data[(y * bbox.w + x) * 4 + 3] = 0;
    }
  ctx.putImageData(id, 0, 0);
  return c.toDataURL('image/png');
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], w = CANVAS_W, h = CANVAS_H) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.points.length < 1) continue;
    ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.source === 'contour' ? '#2b5fb8' : '#222';
    ctx.lineWidth = s.width;
    ctx.beginPath();
    ctx.moveTo(s.points[0].x * w, s.points[0].y * h);
    for (const p of s.points.slice(1)) ctx.lineTo(p.x * w, p.y * h);
    if (s.points.length === 1) ctx.lineTo(s.points[0].x * w + 0.1, s.points[0].y * h);
    ctx.stroke();
  }
  ctx.restore();
}

/** sketch: object silhouette + layout boxes + user strokes, rendered as the 800×600 conditioning image. */
export async function renderSketch(found_object: string, layout: Layout, strokes: Stroke[]): Promise<string> {
  const [c, ctx] = makeCanvas(CANVAS_W, CANVAS_H);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  const obj = layout.find((b) => b.kind === 'object');
  if (obj) {
    const img = await loadImage(found_object);
    const [oc, octx] = makeCanvas(img.width, img.height);
    octx.drawImage(img, 0, 0);
    octx.globalCompositeOperation = 'source-in';
    octx.fillStyle = '#9a9a9a';
    octx.fillRect(0, 0, img.width, img.height);
    ctx.drawImage(oc, obj.x * CANVAS_W, obj.y * CANVAS_H, obj.w * CANVAS_W, obj.h * CANVAS_H);
  }
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 2;
  ctx.font = '14px sans-serif';
  for (const b of layout.filter((b) => b.kind === 'element')) {
    ctx.strokeStyle = '#d07a2a';
    ctx.strokeRect(b.x * CANVAS_W, b.y * CANVAS_H, b.w * CANVAS_W, b.h * CANVAS_H);
    ctx.fillStyle = '#d07a2a';
    ctx.fillText(b.label, b.x * CANVAS_W + 4, b.y * CANVAS_H + 16);
  }
  ctx.restore();
  // Strokes go on their own layer so the eraser only removes strokes.
  const [sc, sctx] = makeCanvas(CANVAS_W, CANVAS_H);
  drawStrokes(sctx, strokes);
  ctx.drawImage(sc, 0, 0);
  return c.toDataURL('image/png');
}

export function svgToDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export async function rasterizeSvg(svg: string, w = CANVAS_W, h = CANVAS_H): Promise<HTMLCanvasElement> {
  const img = await loadImage(svgToDataUrl(svg));
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return c;
}

export function boxPx(b: Box) {
  return { x: b.x * CANVAS_W, y: b.y * CANVAS_H, w: b.w * CANVAS_W, h: b.h * CANVAS_H };
}

export function dist(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
