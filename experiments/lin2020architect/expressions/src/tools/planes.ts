// P1/P2 [tool_1 extract]: camera_feed -> planes*  (deterministic colour region growing on a coarse grid)
import type { Plane, Rect } from '../../shared/types.ts';

export interface Pixels {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

export interface ExtractOptions {
  cols?: number;
  rows?: number;
  threshold?: number; // RGB distance for region membership
  minArea?: number; // fraction of the frame
  maxPlanes?: number;
}

const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

export function extractPlanes(px: Pixels, opts: ExtractOptions = {}): Plane[] {
  const cols = opts.cols ?? 80;
  const rows = opts.rows ?? 60;
  const T = opts.threshold ?? 16;
  const minArea = opts.minArea ?? 0.004;
  const maxPlanes = opts.maxPlanes ?? 16;
  const n = cols * rows;

  // 1. average colour per grid cell
  const raw = new Float32Array(n * 3);
  const cnt = new Float32Array(n);
  for (let y = 0; y < px.height; y++) {
    const gy = Math.min(rows - 1, Math.floor((y * rows) / px.height));
    for (let x = 0; x < px.width; x++) {
      const gx = Math.min(cols - 1, Math.floor((x * cols) / px.width));
      const c = gy * cols + gx;
      const i = (y * px.width + x) * 4;
      raw[c * 3] += px.data[i];
      raw[c * 3 + 1] += px.data[i + 1];
      raw[c * 3 + 2] += px.data[i + 2];
      cnt[c]++;
    }
  }
  for (let c = 0; c < n; c++) for (let k = 0; k < 3; k++) raw[c * 3 + k] /= Math.max(1, cnt[c]);

  // 2. light 3x3 median-free smoothing (mean) to suppress sensor noise, but keep hard edges: only
  //    average neighbours that are already close in colour.
  const col = new Float32Array(n * 3);
  for (let gy = 0; gy < rows; gy++)
    for (let gx = 0; gx < cols; gx++) {
      const c = gy * cols + gx;
      let s0 = 0, s1 = 0, s2 = 0, m = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = gx + dx, y = gy + dy;
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          const o = y * cols + x;
          if (dist(raw, c, raw, o) > T) continue;
          s0 += raw[o * 3]; s1 += raw[o * 3 + 1]; s2 += raw[o * 3 + 2]; m++;
        }
      col[c * 3] = s0 / m; col[c * 3 + 1] = s1 / m; col[c * 3 + 2] = s2 / m;
    }

  // 3. region growing against the running region mean
  const label = new Int32Array(n).fill(-1);
  const regions: { cells: number[]; mean: [number, number, number] }[] = [];
  const queue = new Int32Array(n);
  for (let seed = 0; seed < n; seed++) {
    if (label[seed] >= 0) continue;
    const id = regions.length;
    const mean: [number, number, number] = [col[seed * 3], col[seed * 3 + 1], col[seed * 3 + 2]];
    const cells: number[] = [];
    let head = 0, tail = 0;
    queue[tail++] = seed;
    label[seed] = id;
    while (head < tail) {
      const c = queue[head++];
      cells.push(c);
      const k = cells.length;
      for (let j = 0; j < 3; j++) mean[j] += (col[c * 3 + j] - mean[j]) / k;
      const gx = c % cols, gy = (c - gx) / cols;
      const nb = [gx > 0 ? c - 1 : -1, gx < cols - 1 ? c + 1 : -1, gy > 0 ? c - cols : -1, gy < rows - 1 ? c + cols : -1];
      for (const o of nb) {
        if (o < 0 || label[o] >= 0) continue;
        const d = Math.hypot(col[o * 3] - mean[0], col[o * 3 + 1] - mean[1], col[o * 3 + 2] - mean[2]);
        if (d <= T) {
          label[o] = id;
          queue[tail++] = o;
        }
      }
    }
    regions.push({ cells, mean });
  }

  // 4. keep large regions, describe them as planes
  const planes: Plane[] = regions
    .filter((r) => r.cells.length / n >= minArea && thickness(r.cells, cols) >= 1.8)
    .sort((a, b) => b.cells.length - a.cells.length)
    .slice(0, maxPlanes)
    .map((r, i) => {
      let x0 = cols, y0 = rows, x1 = 0, y1 = 0, sy = 0;
      for (const c of r.cells) {
        const gx = c % cols, gy = (c - gx) / cols;
        x0 = Math.min(x0, gx); y0 = Math.min(y0, gy); x1 = Math.max(x1, gx); y1 = Math.max(y1, gy); sy += gy;
      }
      const bbox: Rect = { x: x0 / cols, y: y0 / rows, w: (x1 - x0 + 1) / cols, h: (y1 - y0 + 1) / rows };
      const cy = (sy / r.cells.length + 0.5) / rows;
      const aspect = (bbox.w * cols) / (bbox.h * rows); // in grid cells
      const horizontal = aspect > 3 || (aspect > 1.8 && cy > 0.45) || (bbox.y + bbox.h > 0.97 && cy > 0.7);
      return {
        id: `plane_${i + 1}`,
        bbox,
        area: r.cells.length / n,
        color: hex(...r.mean),
        orientation: horizontal ? 'horizontal' : 'vertical',
        cells: r.cells,
        grid: { cols, rows },
      } satisfies Plane;
    });
  return planes;
}

/** Mean thickness of a region in cells: drops 1-cell slivers along colour edges. */
function thickness(cells: number[], cols: number) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of cells) {
    const gx = c % cols, gy = (c - gx) / cols;
    x0 = Math.min(x0, gx); x1 = Math.max(x1, gx); y0 = Math.min(y0, gy); y1 = Math.max(y1, gy);
  }
  return cells.length / Math.max(x1 - x0 + 1, y1 - y0 + 1);
}

function dist(a: Float32Array, i: number, b: Float32Array, j: number) {
  return Math.hypot(a[i * 3] - b[j * 3], a[i * 3 + 1] - b[j * 3 + 1], a[i * 3 + 2] - b[j * 3 + 2]);
}

/** Does the plane's region contain the normalised point? */
export function planeContains(p: Plane, x: number, y: number): boolean {
  const gx = Math.floor(x * p.grid.cols), gy = Math.floor(y * p.grid.rows);
  if (gx < 0 || gy < 0 || gx >= p.grid.cols || gy >= p.grid.rows) return false;
  return cellSet(p).has(gy * p.grid.cols + gx);
}

const setCache = new WeakMap<Plane, Set<number>>();
function cellSet(p: Plane) {
  let s = setCache.get(p);
  if (!s) setCache.set(p, (s = new Set(p.cells)));
  return s;
}

/** Smallest plane whose region contains the point; otherwise the nearest plane within `snapCells` grid cells. */
export function planeAt(planes: Plane[], x: number, y: number, snapCells = 3): Plane | null {
  let best: Plane | null = null;
  for (const p of planes) if (planeContains(p, x, y) && (!best || p.area < best.area)) best = p;
  if (best || !planes.length || snapCells <= 0) return best;
  const { cols, rows } = planes[0].grid;
  let bd = Infinity;
  for (let dy = -snapCells; dy <= snapCells; dy++)
    for (let dx = -snapCells; dx <= snapCells; dx++) {
      const d = Math.hypot(dx, dy);
      if (d >= bd) continue;
      const px = x + dx / cols, py = y + dy / rows;
      for (const p of planes) if (planeContains(p, px, py)) { best = p; bd = d; }
    }
  return best;
}

/** SVG path of the plane's cells in a frame of size W x H. */
export function planePath(p: Plane, W: number, H: number): string {
  const cw = W / p.grid.cols, ch = H / p.grid.rows;
  // merge horizontal runs for a shorter path
  const rows = new Map<number, number[]>();
  for (const c of p.cells) {
    const gx = c % p.grid.cols, gy = (c - gx) / p.grid.cols;
    (rows.get(gy) ?? rows.set(gy, []).get(gy)!).push(gx);
  }
  let d = '';
  for (const [gy, xs] of rows) {
    xs.sort((a, b) => a - b);
    let start = xs[0], prev = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === prev + 1) { prev = xs[i]; continue; }
      d += `M${(start * cw).toFixed(1)} ${(gy * ch).toFixed(1)}h${((prev - start + 1) * cw).toFixed(1)}v${ch.toFixed(1)}h${(-(prev - start + 1) * cw).toFixed(1)}z`;
      if (i < xs.length) start = prev = xs[i];
    }
  }
  return d;
}

/** Browser helper: decode a data URL into pixels. */
export async function loadPixels(dataUrl: string, maxW = 320): Promise<Pixels> {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxW / img.naturalWidth);
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  return { data: d.data, width: w, height: h };
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = src;
  });
}
