/**
 * tool_1 decompose / translate steps that prepare model inputs from canvas_1.
 *  - Process 7: canvas_1 -> image_input_1 + color_control_1 + edge_control_1 + softedge_control_1
 *  - Process 8: generation_regions_1 -> mask_1
 *  - Process 9: canvas_1 -> color_control_2 + edge_control_2
 * Pure pixel functions are exported separately for testing.
 */
import { CANVAS_SIZE, type CanvasDoc, type Region } from '../types';
import { makeCanvas } from '../canvas/images';
import { rasterizeDoc } from '../canvas/render';

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export function grayscale(p: Pixels): Float32Array {
  const g = new Float32Array(p.width * p.height);
  for (let i = 0; i < g.length; i++) {
    g[i] = 0.299 * p.data[i * 4] + 0.587 * p.data[i * 4 + 1] + 0.114 * p.data[i * 4 + 2];
  }
  return g;
}

export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; }
      }
      tmp[y * w + x] = s / n;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; }
      }
      out[y * w + x] = s / n;
    }
  return out;
}

export function sobel(g: Float32Array, w: number, h: number): Float32Array {
  const m = new Float32Array(g.length);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1] + g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1];
      const gy = -g[i - w - 1] - 2 * g[i - w] - g[i - w + 1] + g[i + w - 1] + 2 * g[i + w] + g[i + w + 1];
      m[i] = Math.hypot(gx, gy);
    }
  return m;
}

function toRgba(v: Float32Array, w: number, h: number): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < v.length; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v[i];
    data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h };
}

/** Hard edge map (Canny-like: blur, Sobel, threshold) — white edges on black. */
export function edgeMap(p: Pixels, threshold = 60): Pixels {
  const g = boxBlur(grayscale(p), p.width, p.height, 1);
  const m = sobel(g, p.width, p.height);
  const out = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = m[i] > threshold ? 255 : 0;
  return toRgba(out, p.width, p.height);
}

/** Soft edge map (HED-like: smoothed gradient magnitude) — grey-level contours on black. */
export function softEdgeMap(p: Pixels): Pixels {
  const g = boxBlur(grayscale(p), p.width, p.height, 2);
  const m = boxBlur(sobel(g, p.width, p.height), p.width, p.height, 2);
  let max = 1;
  for (const v of m) if (v > max) max = v;
  const out = new Float32Array(m.length);
  for (let i = 0; i < m.length; i++) out[i] = Math.min(255, Math.sqrt(m[i] / max) * 255);
  return toRgba(out, p.width, p.height);
}

function pixelsToDataUrl(p: Pixels): string {
  const [c, ctx] = makeCanvas(p.width, p.height);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return c.toDataURL('image/png');
}

/** Colour layout: downsample to a coarse grid, then upscale with nearest neighbour (colour ControlNet style). */
function colorLayout(src: HTMLCanvasElement, grid = 16): string {
  const [small, sctx] = makeCanvas(grid, grid);
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(src, 0, 0, grid, grid);
  const [big, bctx] = makeCanvas(CANVAS_SIZE, CANVAS_SIZE);
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(small, 0, 0, CANVAS_SIZE, CANVAS_SIZE);
  return big.toDataURL('image/png');
}

function readPixels(c: HTMLCanvasElement): Pixels {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { data: d.data, width: d.width, height: d.height };
}

export interface GlobalControls {
  image_input: string;
  color_control: string;
  edge_control: string;
  softedge_control: string;
}

/** Process 7 — [tool_1 decompose]. */
export async function decomposeGlobal(canvas: CanvasDoc): Promise<GlobalControls> {
  const c = await rasterizeDoc(canvas);
  const px = readPixels(c);
  return {
    image_input: c.toDataURL('image/png'),
    color_control: colorLayout(c),
    edge_control: pixelsToDataUrl(edgeMap(px)),
    softedge_control: pixelsToDataUrl(softEdgeMap(px)),
  };
}

/** Process 9 — [tool_1 decompose]: two ControlNet inputs. */
export async function decomposeTextFirst(canvas: CanvasDoc): Promise<{ color_control: string; edge_control: string }> {
  const c = await rasterizeDoc(canvas);
  return { color_control: colorLayout(c), edge_control: pixelsToDataUrl(edgeMap(readPixels(c))) };
}

/** Process 8 — [tool_1 translate]: generation_regions_1 -> mask_1 (white = regenerate). */
export function regionsToMask(regions: Region[]): string {
  const [c, ctx] = makeCanvas(CANVAS_SIZE, CANVAS_SIZE);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  ctx.fillStyle = '#fff';
  for (const r of regions) {
    if (r.length < 3) continue;
    ctx.beginPath();
    r.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  return c.toDataURL('image/png');
}

export async function canvasPng(canvas: CanvasDoc): Promise<string> {
  return (await rasterizeDoc(canvas)).toDataURL('image/png');
}
