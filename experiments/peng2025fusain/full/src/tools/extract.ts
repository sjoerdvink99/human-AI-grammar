/** tool_1 (web application) extraction and translation steps. */
import { CANVAS_SIZE, type CanvasDoc, type ObjectItem, type Region, type TextureBrush } from '../types';
import { makeCanvas } from '../canvas/images';

export function bbox(region: Region) {
  const xs = region.map((p) => p.x);
  const ys = region.map((p) => p.y);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  return { x, y, w: Math.ceil(Math.max(...xs)) - x, h: Math.ceil(Math.max(...ys)) - y };
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Process 2 — [tool_1 extract]: object_region_1 on a source image -> object_1 (transparent cut-out). */
export function extractObject(img: HTMLImageElement, region: Region): ObjectItem {
  const b = bbox(region);
  if (b.w < 4 || b.h < 4) throw new Error('Circle a larger area');
  const [c, ctx] = makeCanvas(b.w, b.h);
  ctx.beginPath();
  region.forEach((p, i) => (i ? ctx.lineTo(p.x - b.x, p.y - b.y) : ctx.moveTo(p.x - b.x, p.y - b.y)));
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, -b.x, -b.y);
  // Place on canvas: centred, at most 60% of the canvas.
  const scale = Math.min(1, (CANVAS_SIZE * 0.6) / Math.max(b.w, b.h));
  const w = b.w * scale;
  const h = b.h * scale;
  return { kind: 'object', id: uid(), src: c.toDataURL('image/png'), x: (CANVAS_SIZE - w) / 2, y: (CANVAS_SIZE - h) / 2, w, h };
}

/** Process 4 — [tool_1 extract]: texture_region_1 -> texture_1 (pattern tile for the texture pen). */
export function extractTexture(img: HTMLImageElement, region: Region, prev?: TextureBrush): TextureBrush {
  const b = bbox(region);
  if (b.w < 4 || b.h < 4) throw new Error('Select a larger textured area');
  const [c, ctx] = makeCanvas(b.w, b.h);
  ctx.drawImage(img, -b.x, -b.y);
  return { src: c.toDataURL('image/png'), size: prev?.size ?? 48, gap: prev?.gap ?? 0 };
}

/** Process 10 — [tool_1 translate]: image_to_reuse_1 -> canvas_2 (the generated image becomes the new canvas). */
export function imageToCanvas(png: string): CanvasDoc {
  return { items: [{ kind: 'object', id: uid(), src: png, x: 0, y: 0, w: CANVAS_SIZE, h: CANVAS_SIZE }] };
}
