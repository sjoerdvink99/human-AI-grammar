// Browser canvas helpers: cut-out of found_object, click marker for model_1, SVG rendering,
// image features for tool_1, and tool_2's raster steps (mask → contour, contour sketch, compose).
import type { Box, FoundObject, ImageCandidate, Photo, Point, Rect, Stroke } from '../types';
import { CANVAS } from '../types';
import { contourRuns, pencilPasses, simplify, traceContour } from './tool2';

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed to load'));
    img.src = src;
  });
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return { c, ctx: c.getContext('2d')! };
}

/** Read a File into a Photo, downscaled to at most `max` px on the long side. */
export async function fileToPhoto(file: File, max = 1024): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const { c, ctx } = canvas(img.width * s, img.height * s);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL('image/jpeg', 0.9), width: c.width, height: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Copy of the photo with a crosshair at the click, so model_1 can see where the user clicked. */
export async function markClick(photo: Photo, click: Point): Promise<string> {
  const img = await loadImage(photo.dataUrl);
  const { c, ctx } = canvas(photo.width, photo.height);
  ctx.drawImage(img, 0, 0);
  const r = Math.max(8, photo.width / 60);
  ctx.strokeStyle = '#ff00ff';
  ctx.lineWidth = Math.max(2, r / 4);
  ctx.beginPath();
  ctx.moveTo(click.x - r * 2, click.y); ctx.lineTo(click.x + r * 2, click.y);
  ctx.moveTo(click.x, click.y - r * 2); ctx.lineTo(click.x, click.y + r * 2);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(click.x, click.y, r, 0, Math.PI * 2); ctx.stroke();
  return c.toDataURL('image/png');
}

/** found_object: the photo clipped to the mask polygon, cropped to its bbox, transparent elsewhere. */
export async function cutOut(photo: Photo, polygon: Point[], bbox: Rect, label: string): Promise<FoundObject> {
  const img = await loadImage(photo.dataUrl);
  const { c, ctx } = canvas(bbox.w, bbox.h);
  ctx.beginPath();
  polygon.forEach((p, i) => (i ? ctx.lineTo(p.x - bbox.x, p.y - bbox.y) : ctx.moveTo(p.x - bbox.x, p.y - bbox.y)));
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, -bbox.x, -bbox.y);
  return { dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height, label };
}

export const svgToDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
export const toCandidate = (id: string, svg: string): ImageCandidate => ({ id, svg, dataUrl: svgToDataUrl(svg) });

/** 24×24 greyscale features of a rendered image (null when it fails to render). Used by tool_1. */
export async function imageFeatures(dataUrl: string, size = 24): Promise<number[] | null> {
  try {
    const img = await loadImage(dataUrl);
    const { ctx } = canvas(size, size);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    const d = ctx.getImageData(0, 0, size, size).data;
    const f: number[] = [];
    for (let i = 0; i < d.length; i += 4) f.push((d[i] + d[i + 1] + d[i + 2]) / (3 * 255));
    return f;
  } catch {
    return null;
  }
}

/** Rasterise an image (e.g. SVG) to a PNG data URL — models read PNG files. */
export async function toPng(dataUrl: string, size = CANVAS): Promise<string> {
  const img = await loadImage(dataUrl);
  const { c, ctx } = canvas(size, size);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  return c.toDataURL('image/png');
}

/** Render strokes → PNG data URL. */
export function strokesToPng(strokes: Stroke[], size = CANVAS, background = '#fff'): string {
  const { c, ctx } = canvas(size, size);
  ctx.fillStyle = background; ctx.fillRect(0, 0, size, size);
  drawStrokes(ctx, strokes);
  return c.toDataURL('image/png');
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width;
    ctx.beginPath();
    s.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (s.points.length === 1) ctx.lineTo(s.points[0].x + 0.1, s.points[0].y);
    ctx.stroke();
  }
}

// ---------------- tool_2 ----------------

/** tool_2 extract: rasterise object_mask (relative to found_object) and trace its contour. */
export function tool2ExtractContour(polygon: Point[], bbox: Rect): Point[] {
  const w = Math.max(1, Math.round(bbox.w)), h = Math.max(1, Math.round(bbox.h));
  const { ctx } = canvas(w, h);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  polygon.forEach((p, i) => (i ? ctx.lineTo(p.x - bbox.x, p.y - bbox.y) : ctx.moveTo(p.x - bbox.x, p.y - bbox.y)));
  ctx.closePath(); ctx.fill();
  const d = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  return simplify(traceContour(mask, w, h), 0.75);
}

/** tool_2 translate: selected contour region → pencil-style contour sketch PNG (found-object size). */
export function tool2ContourSketch(contour: Point[], region: number[], w: number, h: number): string {
  const { c, ctx } = canvas(w, h);
  const runs = contourRuns(region, contour.length);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  runs.forEach((run, k) => {
    const pts = run.map((i) => contour[i]);
    pencilPasses(pts, 3, Math.max(0.8, w / 300), 11 + k).forEach((pass, j) => {
      ctx.strokeStyle = j === 0 ? 'rgba(40,40,40,0.9)' : 'rgba(70,70,70,0.45)';
      ctx.lineWidth = j === 0 ? 1.8 : 1;
      ctx.beginPath();
      pass.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    });
  });
  return c.toDataURL('image/png');
}

/** tool_2 compose: pencil_sketch + found_object (pasted at its layout box) → drawing_reference PNG. */
export async function tool2Compose(pencilSketch: ImageCandidate, foundObject: FoundObject, objectBox: Box): Promise<string> {
  const [sk, obj] = await Promise.all([loadImage(pencilSketch.dataUrl), loadImage(foundObject.dataUrl)]);
  const { c, ctx } = canvas(CANVAS, CANVAS);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, CANVAS, CANVAS);
  ctx.drawImage(sk, 0, 0, CANVAS, CANVAS);
  ctx.drawImage(obj, objectBox.x, objectBox.y, objectBox.w, objectBox.h);
  return c.toDataURL('image/png');
}

/** Final drawing export: reference (optional) underneath + user strokes. */
export async function flattenDrawing(strokes: Stroke[], base?: string): Promise<string> {
  const { c, ctx } = canvas(CANVAS, CANVAS);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, CANVAS, CANVAS);
  if (base) ctx.drawImage(await loadImage(base), 0, 0, CANVAS, CANVAS);
  drawStrokes(ctx, strokes);
  return c.toDataURL('image/png');
}
