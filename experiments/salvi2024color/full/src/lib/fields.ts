// sample_field: built-in scalar fields and CSV upload.
import type { ScalarField } from '../types';

const SIZE = 128;

function normalise(values: Float32Array): Float32Array {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  return values.map((v) => (v - lo) / span);
}

function make(name: string, fn: (x: number, y: number) => number): ScalarField {
  const values = new Float32Array(SIZE * SIZE);
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) values[j * SIZE + i] = fn(i / (SIZE - 1), j / (SIZE - 1));
  return { name, width: SIZE, height: SIZE, values: normalise(values) };
}

function hash(i: number, j: number) {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function builtinFields(): ScalarField[] {
  return [
    make('Gaussian mixture', (x, y) => {
      const g = (cx: number, cy: number, s: number, w: number) => w * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
      return g(0.3, 0.35, 0.12, 1) + g(0.7, 0.6, 0.18, 0.8) + g(0.55, 0.2, 0.06, 0.6) - g(0.25, 0.8, 0.1, 0.5);
    }),
    make('Ripple', (x, y) => {
      const r = Math.hypot(x - 0.5, y - 0.5) * 30 + 0.001;
      return Math.sin(r) / r;
    }),
    make('Fractal noise', (x, y) => {
      let v = 0, amp = 1, freq = 4;
      for (let o = 0; o < 5; o++) {
        v += amp * valueNoise(x * freq, y * freq);
        amp *= 0.5;
        freq *= 2;
      }
      return v;
    }),
    make('Ramp + sine', (x, y) => x + 0.05 * Math.sin(y * Math.PI * 8)),
  ];
}

/** Parse a CSV/TSV grid of numbers (rows = y) into a field. */
export function parseFieldCsv(name: string, text: string): ScalarField {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((r) => r.split(/[,;\t ]+/).filter(Boolean).map(Number));
  const width = Math.min(...rows.map((r) => r.length));
  if (!rows.length || !width || rows.some((r) => r.slice(0, width).some((v) => !Number.isFinite(v))))
    throw new Error('Expected a grid of numbers (one row per line).');
  const values = new Float32Array(rows.length * width);
  rows.forEach((r, j) => r.slice(0, width).forEach((v, i) => (values[j * width + i] = v)));
  return { name, width, height: rows.length, values: normalise(values) };
}
