/** Shared deterministic raster helpers used by the tool steps. */
import { CANVAS_H, CANVAS_W, type Canvas, type Layer } from "../state";

const cache = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(src: string): Promise<HTMLImageElement> {
  let p = cache.get(src);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => {
        cache.delete(src);
        reject(new Error("image failed to load"));
      };
      img.src = src;
    });
    cache.set(src, p);
    if (cache.size > 300) cache.delete(cache.keys().next().value!);
  }
  return p;
}

export function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  return { c, ctx };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function normRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export async function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer) {
  if (!layer.visible) return;
  const img = await loadImage(layer.src);
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  ctx.drawImage(img, layer.x, layer.y, layer.w, layer.h);
  ctx.restore();
}

/** r3 as pixels: all visible layers over a white ground. */
export async function flatten(canvas: Canvas, background = "#ffffff"): Promise<HTMLCanvasElement> {
  const { c, ctx } = makeCanvas(CANVAS_W, CANVAS_H);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  for (const l of canvas.layers) await drawLayer(ctx, l);
  return c;
}

export const toPng = (c: HTMLCanvasElement) => c.toDataURL("image/png");
