// sample_field: built-in synthetic scalar fields, or a numeric CSV grid uploaded by the user.
import type { SampleField } from '../types';

const W = 160;
const H = 100;

function normalize(name: string, width: number, height: number, values: number[]): SampleField {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  return { name, width, height, values: values.map((v) => (v - lo) / span) };
}

function grid(f: (x: number, y: number) => number): number[] {
  const out: number[] = [];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) out.push(f(i / (W - 1), j / (H - 1)));
  return out;
}

export const SAMPLE_FIELDS: Record<string, () => SampleField> = {
  'Gaussian peaks': () =>
    normalize(
      'Gaussian peaks',
      W,
      H,
      grid((x, y) => {
        const g = (cx: number, cy: number, s: number, a: number) =>
          a * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
        return g(0.25, 0.35, 0.12, 1) + g(0.7, 0.6, 0.18, 0.8) + g(0.55, 0.2, 0.05, 0.5) - g(0.4, 0.8, 0.1, 0.6);
      }),
    ),
  'Terrain (fractal)': () =>
    normalize(
      'Terrain (fractal)',
      W,
      H,
      grid((x, y) => {
        let v = 0;
        for (let o = 1; o <= 5; o++) {
          const f = 2 ** o;
          v += (Math.sin(x * f * 3.1 + o * 1.7) * Math.cos(y * f * 2.3 + o * 0.9)) / f;
        }
        return v + 0.6 * x;
      }),
    ),
  'Linear ramp': () => normalize('Linear ramp', W, H, grid((x) => x)),
};

/** Parse a CSV/whitespace grid of numbers (rows = lines). */
export function parseFieldCsv(name: string, text: string): SampleField {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim().split(/[,;\s]+/).filter(Boolean).map(Number))
    .filter((r) => r.length > 0);
  if (rows.length < 2) throw new Error('Need at least two rows of numbers.');
  const width = Math.min(...rows.map((r) => r.length));
  const values = rows.flatMap((r) => r.slice(0, width));
  if (values.some((v) => !Number.isFinite(v))) throw new Error('Non-numeric value in CSV.');
  return normalize(name, width, rows.length, values);
}

/** Kovesi-style sine-ramp test image: ramp with a sinusoid whose amplitude fades downwards. */
export function sineRamp(width = 320, height = 80): SampleField {
  const values: number[] = [];
  for (let j = 0; j < height; j++) {
    const amp = 0.05 * (1 - j / (height - 1)) ** 2;
    for (let i = 0; i < width; i++) {
      const x = i / (width - 1);
      values.push(Math.min(1, Math.max(0, x * (1 - 2 * 0.05) + 0.05 + amp * Math.sin(2 * Math.PI * i / 8))));
    }
  }
  return { name: 'Sine ramp', width, height, values };
}
