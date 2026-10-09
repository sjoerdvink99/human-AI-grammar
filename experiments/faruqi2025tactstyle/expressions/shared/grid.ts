import type { Grid } from "./types.ts";

const wrap = (i: number, n: number) => ((i % n) + n) % n;

export function get(g: Grid, x: number, y: number): number {
  return g.data[wrap(y, g.size) * g.size + wrap(x, g.size)];
}

/** Bilinear sample with wrap-around; u,v in grid cells. */
export function sampleWrapped(g: Grid, u: number, v: number): number {
  const x0 = Math.floor(u), y0 = Math.floor(v);
  const fx = u - x0, fy = v - y0;
  const a = get(g, x0, y0), b = get(g, x0 + 1, y0), c = get(g, x0, y0 + 1), d = get(g, x0 + 1, y0 + 1);
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

/** Smooth (Catmull-Rom) wrapped sample, used for displacement so 32×32 grids do not look faceted. */
export function sampleCubicWrapped(g: Grid, u: number, v: number): number {
  const x0 = Math.floor(u), y0 = Math.floor(v);
  const fx = u - x0, fy = v - y0;
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const rows: number[] = [];
  for (let j = -1; j <= 2; j++) {
    rows.push(cr(get(g, x0 - 1, y0 + j), get(g, x0, y0 + j), get(g, x0 + 1, y0 + j), get(g, x0 + 2, y0 + j), fx));
  }
  return Math.min(1, Math.max(0, cr(rows[0], rows[1], rows[2], rows[3], fy)));
}

export function resample(g: Grid, size: number): Grid {
  const data: number[] = [];
  const s = g.size / size;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) data.push(sampleWrapped(g, (x + 0.5) * s - 0.5, (y + 0.5) * s - 0.5));
  return { size, data };
}

export function boxBlur(g: Grid, radius: number): Grid {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return { size: g.size, data: [...g.data] };
  const data: number[] = [];
  for (let y = 0; y < g.size; y++)
    for (let x = 0; x < g.size; x++) {
      let s = 0, n = 0;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { s += get(g, x + i, y + j); n++; }
      data.push(s / n);
    }
  return { size: g.size, data };
}

export function sobel(g: Grid): Grid {
  const data: number[] = [];
  let max = 1e-6;
  for (let y = 0; y < g.size; y++)
    for (let x = 0; x < g.size; x++) {
      const gx = get(g, x + 1, y - 1) + 2 * get(g, x + 1, y) + get(g, x + 1, y + 1) - get(g, x - 1, y - 1) - 2 * get(g, x - 1, y) - get(g, x - 1, y + 1);
      const gy = get(g, x - 1, y + 1) + 2 * get(g, x, y + 1) + get(g, x + 1, y + 1) - get(g, x - 1, y - 1) - 2 * get(g, x, y - 1) - get(g, x + 1, y - 1);
      const m = Math.hypot(gx, gy);
      max = Math.max(max, m);
      data.push(m);
    }
  return { size: g.size, data: data.map((v) => v / max) };
}

export function mse(a: Grid, b: Grid): number {
  const bb = a.size === b.size ? b : resample(b, a.size);
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += (a.data[i] - bb.data[i]) ** 2;
  return s / a.data.length;
}

/** Encode a grid as rows of digits 0–9 (the text format exchanged with the model). */
export function gridToDigits(g: Grid): string[] {
  const rows: string[] = [];
  for (let y = 0; y < g.size; y++) {
    let r = "";
    for (let x = 0; x < g.size; x++) r += Math.min(9, Math.max(0, Math.round(g.data[y * g.size + x] * 9)));
    rows.push(r);
  }
  return rows;
}

/** Parse and validate rows of digits; throws with a readable message if malformed. */
export function digitsToGrid(rows: unknown, size: number): Grid {
  if (!Array.isArray(rows)) throw new Error("heightfield must be an array of strings");
  if (rows.length !== size) throw new Error(`heightfield must have ${size} rows, got ${rows.length}`);
  const data: number[] = [];
  rows.forEach((r, i) => {
    if (typeof r !== "string" || !new RegExp(`^[0-9]{${size}}$`).test(r.trim()))
      throw new Error(`row ${i} must be exactly ${size} digits 0-9`);
    for (const ch of r.trim()) data.push(Number(ch) / 9);
  });
  const min = Math.min(...data), max = Math.max(...data);
  if (max - min < 0.1) throw new Error("heightfield is flat (no relief)");
  return { size, data };
}
