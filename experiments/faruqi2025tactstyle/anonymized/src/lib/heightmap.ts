/** Spatial artifact type used for r5, r6, r7, r12, ... : a grid of elevations in 0..~1. */
export interface Heightmap {
  w: number;
  h: number;
  data: Float32Array;
}

export function createHeightmap(w: number, h: number, fill = 0): Heightmap {
  const data = new Float32Array(w * h);
  if (fill) data.fill(fill);
  return { w, h, data };
}

export function cloneHeightmap(hm: Heightmap): Heightmap {
  return { w: hm.w, h: hm.h, data: new Float32Array(hm.data) };
}

export function sample(hm: Heightmap, x: number, y: number): number {
  // bilinear sample, x/y in pixel space
  const cx = Math.max(0, Math.min(hm.w - 1, x));
  const cy = Math.max(0, Math.min(hm.h - 1, y));
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  const x1 = Math.min(hm.w - 1, x0 + 1), y1 = Math.min(hm.h - 1, y0 + 1);
  const fx = cx - x0, fy = cy - y0;
  const d = hm.data, w = hm.w;
  const a = d[y0 * w + x0] * (1 - fx) + d[y0 * w + x1] * fx;
  const b = d[y1 * w + x0] * (1 - fx) + d[y1 * w + x1] * fx;
  return a * (1 - fy) + b * fy;
}

export function resample(hm: Heightmap, w: number, h: number): Heightmap {
  const out = createHeightmap(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      out.data[y * w + x] = sample(hm, ((x + 0.5) * hm.w) / w - 0.5, ((y + 0.5) * hm.h) / h - 0.5);
  return out;
}

export function minMax(hm: Heightmap): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of hm.data) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

// ---------- seeded noise for procedural terrains ----------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoiseLattice(seed: number, n: number): Float32Array {
  const rnd = mulberry32(seed);
  const lat = new Float32Array(n * n);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  return lat;
}

/** Fractal value noise in 0..1 */
export function fbm(w: number, h: number, seed: number, octaves = 5, baseCells = 4, persistence = 0.5): Heightmap {
  const out = createHeightmap(w, h);
  let amp = 1, total = 0, cells = baseCells;
  for (let o = 0; o < octaves; o++) {
    const n = cells + 1;
    const lat = valueNoiseLattice(seed * 131 + o * 7919, n);
    const latHm: Heightmap = { w: n, h: n, data: lat };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = sampleSmooth(latHm, (x / w) * cells, (y / h) * cells);
        out.data[y * w + x] += v * amp;
      }
    total += amp;
    amp *= persistence;
    cells *= 2;
  }
  for (let i = 0; i < out.data.length; i++) out.data[i] /= total;
  return out;
}

function sampleSmooth(hm: Heightmap, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const g = (xx: number, yy: number) => hm.data[Math.min(hm.h - 1, yy) * hm.w + Math.min(hm.w - 1, xx)];
  const a = g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx;
  const b = g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx;
  return a * (1 - sy) + b * sy;
}

/** Procedural base terrain used as a starting r5 */
export function proceduralTerrain(size: number, seed: number): Heightmap {
  const n = fbm(size, size, seed, 6, 3, 0.5);
  // contrast stretch with a gentle power curve for valleys
  const [lo, hi] = minMax(n);
  for (let i = 0; i < n.data.length; i++) n.data[i] = Math.pow((n.data[i] - lo) / (hi - lo || 1), 1.4);
  return n;
}

// ---------- image conversions ----------

export function heightmapToGrayDataUrl(hm: Heightmap): string {
  const c = document.createElement('canvas');
  c.width = hm.w;
  c.height = hm.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(hm.w, hm.h);
  for (let i = 0; i < hm.data.length; i++) {
    const v = Math.round(Math.max(0, Math.min(1, hm.data[i])) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

/** Rasterise any image (PNG upload or generated SVG) to a heightmap via luminance. */
export async function imageToHeightmap(src: string, w: number, h: number): Promise<Heightmap> {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const hm = createHeightmap(w, h);
  for (let i = 0; i < w * h; i++)
    hm.data[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
  return hm;
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
