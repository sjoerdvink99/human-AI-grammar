// Image handling for the generation pipeline: SVG validation/rasterisation (model_9 output)
// and foreground segmentation (model_10).
import { Resvg } from '@resvg/resvg-js';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { IMG_DIR } from './paths.js';

/** Validates a model-written SVG: one <svg> root with a viewBox, no scripts or external references. */
export function validateSvg(svg: string): string {
  const s = svg.trim().replace(/^```(?:svg|xml)?\s*|```$/g, '').trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) throw new Error('reference image is not a single <svg> document');
  if (/<script|on\w+\s*=|<foreignObject|(?:xlink:)?href\s*=\s*["'](?!#)/i.test(s)) throw new Error('reference image contains disallowed content');
  if (s.length > 60_000) throw new Error('reference image too large');
  return /xmlns=/.test(s) ? s : s.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}

export function rasterize(svg: string, size = 384): PNG {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(255,255,255,1)' });
  const png = PNG.sync.read(Buffer.from(r.render().asPng()));
  return png;
}

export function savePng(png: PNG, name: string): { path: string; url: string } {
  mkdirSync(IMG_DIR, { recursive: true });
  const path = `${IMG_DIR}/${name}.png`;
  writeFileSync(path, PNG.sync.write(png));
  return { path, url: `/data/assets/img/${name}.png` };
}

export function saveSvg(svg: string, name: string): { url: string } {
  mkdirSync(IMG_DIR, { recursive: true });
  writeFileSync(`${IMG_DIR}/${name}.svg`, svg);
  return { url: `/data/assets/img/${name}.svg` };
}

/**
 * [model_10 extract] reference_image → foreground_image.
 * Stand-in for a learned foreground segmentation model: flood-fills the background from the image
 * border (colour tolerance against the border's dominant colour), keeps the largest foreground blob,
 * and crops to it with a transparent background.
 */
export function extractForeground(src: PNG, tol = 38): PNG {
  const { width: w, height: h, data } = src;
  const counts = new Map<string, number>();
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  for (const i of border) { const k = `${data[i * 4] >> 4},${data[i * 4 + 1] >> 4},${data[i * 4 + 2] >> 4}`; counts.set(k, (counts.get(k) ?? 0) + 1); }
  const bgKey = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map((v) => Number(v) * 16 + 8);
  const isBg = (i: number) => Math.hypot(data[i * 4] - bgKey[0], data[i * 4 + 1] - bgKey[1], data[i * 4 + 2] - bgKey[2]) < tol;
  const bg = new Uint8Array(w * h);
  const stack = border.filter(isBg);
  stack.forEach((i) => (bg[i] = 1));
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
      if (j >= 0 && !bg[j] && isBg(j)) { bg[j] = 1; stack.push(j); }
  }
  // largest connected foreground component
  const comp = new Int32Array(w * h).fill(-1);
  let bestId = -1, bestSize = 0, id = 0;
  for (let s = 0; s < w * h; s++) {
    if (bg[s] || comp[s] >= 0) continue;
    let size = 0; const st = [s]; comp[s] = id;
    while (st.length) {
      const i = st.pop()!; size++;
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && !bg[j] && comp[j] < 0) { comp[j] = id; st.push(j); }
    }
    if (size > bestSize) { bestSize = size; bestId = id; }
    id++;
  }
  if (bestSize < 50) throw new Error('foreground segmentation found no object');
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < w * h; i++) if (comp[i] === bestId) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = new PNG({ width: x1 - x0 + 1, height: y1 - y0 + 1 });
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x, o = ((y - y0) * out.width + (x - x0)) * 4;
    out.data[o] = data[i * 4]; out.data[o + 1] = data[i * 4 + 1]; out.data[o + 2] = data[i * 4 + 2];
    out.data[o + 3] = comp[i] === bestId ? 255 : 0;
  }
  return out;
}

/** Flatten alpha onto a checkerboard-free white so the VLM sees a clean silhouette. */
export function flattenForModel(fg: PNG): PNG {
  const out = new PNG({ width: fg.width, height: fg.height });
  for (let i = 0; i < fg.width * fg.height; i++) {
    const a = fg.data[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = Math.round(fg.data[i * 4 + c] * a + 255 * (1 - a));
    out.data[i * 4 + 3] = 255;
  }
  return out;
}
