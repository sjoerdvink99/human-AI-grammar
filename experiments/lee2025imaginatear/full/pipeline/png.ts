import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';

export function writeRgbPng(path: string, rgb: Uint8Array, w: number, h: number, scale = 1) {
  const png = new PNG({ width: w * scale, height: h * scale });
  for (let y = 0; y < h * scale; y++)
    for (let x = 0; x < w * scale; x++) {
      const s = (Math.floor(y / scale) * w + Math.floor(x / scale)) * 3, d = (y * w * scale + x) * 4;
      png.data[d] = rgb[s]; png.data[d + 1] = rgb[s + 1]; png.data[d + 2] = rgb[s + 2]; png.data[d + 3] = 255;
    }
  writeFileSync(path, PNG.sync.write(png));
}

/** Depth visualisation: near = warm, far = dark blue, missing = black. */
export function writeDepthPng(path: string, depth: Float32Array, w: number, h: number, maxZ = 20) {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const z = depth[i];
    if (!(z > 0)) continue;
    const t = Math.min(1, z / maxZ);
    rgb[i * 3] = Math.round(255 * (1 - t));
    rgb[i * 3 + 1] = Math.round(180 * (1 - Math.abs(t - 0.4) * 2.2 < 0 ? 0 : 1 - Math.abs(t - 0.4) * 2.2));
    rgb[i * 3 + 2] = Math.round(90 + 140 * t);
  }
  writeRgbPng(path, rgb, w, h);
}

export function cropRgb(rgb: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number) {
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(w - 1, Math.ceil(x1)); y1 = Math.min(h - 1, Math.ceil(y1));
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const out = new Uint8Array(cw * ch * 3);
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++)
      for (let c = 0; c < 3; c++) out[(y * cw + x) * 3 + c] = rgb[((y0 + y) * w + x0 + x) * 3 + c];
  return { rgb: out, w: cw, h: ch };
}
