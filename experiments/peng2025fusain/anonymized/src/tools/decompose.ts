/**
 * [tool_1 decompose]
 *  P7: r3 -> r12 (edges) + r13 (colour layout) + r14 (composition) + r15 (values)
 *  P9: r3 -> r13_2 (colour layout) + r14_2 (composition)
 */
import { CANVAS_H, CANVAS_W, type Canvas } from "../state";
import { flatten, loadImage, makeCanvas, toPng } from "./raster";

export interface Decomposition {
  r3: string;
  r12?: string;
  r13: string;
  r14: string;
  r15?: string;
}

const W = CANVAS_W,
  H = CANVAS_H;

function grayscale(d: Uint8ClampedArray): Float32Array {
  const g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return g;
}

/** r12: Sobel edges, dark lines on white */
export function edgeMap(flat: HTMLCanvasElement): string {
  const src = flat.getContext("2d")!.getImageData(0, 0, W, H).data;
  const g = grayscale(src);
  const { c, ctx } = makeCanvas(W, H);
  const out = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = (xx: number, yy: number) => g[Math.min(H - 1, Math.max(0, yy)) * W + Math.min(W - 1, Math.max(0, xx))];
      const gx = -p(x - 1, y - 1) - 2 * p(x - 1, y) - p(x - 1, y + 1) + p(x + 1, y - 1) + 2 * p(x + 1, y) + p(x + 1, y + 1);
      const gy = -p(x - 1, y - 1) - 2 * p(x, y - 1) - p(x + 1, y - 1) + p(x - 1, y + 1) + 2 * p(x, y + 1) + p(x + 1, y + 1);
      const m = Math.hypot(gx, gy);
      const v = m > 80 ? 0 : m > 40 ? 140 : 255;
      const i = (y * W + x) * 4;
      out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
      out.data[i + 3] = 255;
    }
  ctx.putImageData(out, 0, 0);
  return toPng(c);
}

/** r13: coarse colour layout — downsample, smooth upsample, posterise */
export function colorMap(flat: HTMLCanvasElement): string {
  const tiny = makeCanvas(16, 16);
  tiny.ctx.imageSmoothingQuality = "high";
  tiny.ctx.drawImage(flat, 0, 0, 16, 16);
  const { c, ctx } = makeCanvas(W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(tiny.c, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4)
    for (let k = 0; k < 3; k++) d.data[i + k] = Math.round(d.data[i + k] / 32) * 32;
  ctx.putImageData(d, 0, 0);
  return toPng(c);
}

/** r14: composition — each visible layer's silhouette filled with its mean colour, in stacking order */
export async function compositionMap(canvas: Canvas): Promise<string> {
  const { c, ctx } = makeCanvas(W, H);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  for (const layer of canvas.layers) {
    if (!layer.visible) continue;
    const img = await loadImage(layer.src);
    const lc = makeCanvas(W, H);
    lc.ctx.drawImage(img, layer.x, layer.y, layer.w, layer.h);
    const d = lc.ctx.getImageData(0, 0, W, H);
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let i = 0; i < d.data.length; i += 4)
      if (d.data[i + 3] > 128) {
        r += d.data[i];
        g += d.data[i + 1];
        b += d.data[i + 2];
        n++;
      }
    if (!n) continue;
    const fill = [r / n, g / n, b / n].map(Math.round);
    for (let i = 0; i < d.data.length; i += 4) {
      const on = d.data[i + 3] > 128;
      d.data[i] = fill[0];
      d.data[i + 1] = fill[1];
      d.data[i + 2] = fill[2];
      d.data[i + 3] = on ? 255 : 0;
    }
    lc.ctx.putImageData(d, 0, 0);
    ctx.drawImage(lc.c, 0, 0);
    // outline so adjacent same-colour regions stay distinguishable
    ctx.save();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(layer.x + 0.5, layer.y + 0.5, layer.w - 1, layer.h - 1);
    ctx.restore();
  }
  return toPng(c);
}

/** r15: value map — blurred luminance, 5 levels */
export function valueMap(flat: HTMLCanvasElement): string {
  const { c, ctx } = makeCanvas(W, H);
  ctx.filter = "blur(3px) grayscale(1)";
  ctx.drawImage(flat, 0, 0);
  ctx.filter = "none";
  const d = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = Math.round((d.data[i] / 255) * 4) * 63.75;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
  }
  ctx.putImageData(d, 0, 0);
  return toPng(c);
}

/** P7 decomposition: all four maps */
export async function decomposeAll(canvas: Canvas): Promise<Required<Decomposition>> {
  const flat = await flatten(canvas);
  return { r3: toPng(flat), r12: edgeMap(flat), r13: colorMap(flat), r14: await compositionMap(canvas), r15: valueMap(flat) };
}

/** P9 decomposition: colour layout and composition only */
export async function decomposeForPrompt(canvas: Canvas): Promise<Decomposition> {
  const flat = await flatten(canvas);
  return { r3: toPng(flat), r13: colorMap(flat), r14: await compositionMap(canvas) };
}
