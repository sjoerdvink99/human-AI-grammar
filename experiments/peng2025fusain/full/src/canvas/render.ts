/** Rendering of canvas_* (the visual composition) to a 2D context. */
import { CANVAS_SIZE, type CanvasDoc, type CanvasItem, type Point, type StrokeItem, type TextureBrush } from '../types';
import { getImageSync, loadImage, makeCanvas } from './images';

const patternTiles = new Map<string, HTMLCanvasElement>();

function textureTile(t: TextureBrush, onLoad?: () => void): HTMLCanvasElement | undefined {
  const key = `${t.src.length}:${t.src.slice(-64)}:${t.size}:${t.gap}`;
  const hit = patternTiles.get(key);
  if (hit) return hit;
  const img = getImageSync(t.src, onLoad);
  if (!img) return undefined;
  // Tile keeps the texture's aspect ratio; `size` is its longer side, `gap` the spacing between repeats.
  const aspect = img.naturalWidth / img.naturalHeight || 1;
  const w = aspect >= 1 ? t.size : t.size * aspect;
  const h = aspect >= 1 ? t.size / aspect : t.size;
  const [c, ctx] = makeCanvas(Math.max(2, w + t.gap), Math.max(2, h + t.gap));
  ctx.drawImage(img, 0, 0, w, h);
  patternTiles.set(key, c);
  return c;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: Point[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 1) ctx.lineTo(pts[0].x + 0.01, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  if (pts.length > 1) ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: StrokeItem, onLoad?: () => void) {
  if (s.points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = s.width;
  if (s.style.pen === 'texture') {
    const tile = textureTile(s.style.texture, onLoad);
    if (!tile) {
      ctx.restore();
      return;
    }
    const pattern = ctx.createPattern(tile, 'repeat');
    if (pattern) ctx.strokeStyle = pattern;
  } else {
    ctx.strokeStyle = s.style.color;
  }
  tracePath(ctx, s.points);
  ctx.stroke();
  ctx.restore();
}

export function drawItem(ctx: CanvasRenderingContext2D, item: CanvasItem, onLoad?: () => void) {
  if (item.kind === 'object') {
    const img = getImageSync(item.src, onLoad);
    if (img) ctx.drawImage(img, item.x, item.y, item.w, item.h);
  } else {
    drawStroke(ctx, item, onLoad);
  }
}

export function renderDoc(ctx: CanvasRenderingContext2D, doc: CanvasDoc, onLoad?: () => void) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  for (const item of doc.items) drawItem(ctx, item, onLoad);
  ctx.restore();
}

/** Ensure every image a doc depends on is loaded, then rasterise it. */
export async function rasterizeDoc(doc: CanvasDoc): Promise<HTMLCanvasElement> {
  const srcs = new Set<string>();
  for (const it of doc.items) {
    if (it.kind === 'object') srcs.add(it.src);
    else if (it.style.pen === 'texture') srcs.add(it.style.texture.src);
  }
  await Promise.all([...srcs].map((s) => loadImage(s)));
  const [c, ctx] = makeCanvas(CANVAS_SIZE, CANVAS_SIZE);
  renderDoc(ctx, doc);
  return c;
}
