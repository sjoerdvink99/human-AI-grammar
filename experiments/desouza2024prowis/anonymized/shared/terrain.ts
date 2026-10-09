// Procedural default terrain for r1 (a valley with a river bed running across hills).
import { rng } from './simulate.ts';

export function generateTerrain(N: number, seed = 7): number[] {
  const r = rng(seed);
  // value noise at several octaves
  const octave = (cells: number) => {
    const g: number[] = [];
    for (let i = 0; i < (cells + 1) * (cells + 1); i++) g.push(r());
    return (x: number, y: number) => {
      const fx = (x / N) * cells;
      const fy = (y / N) * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const sx = smooth(fx - x0);
      const sy = smooth(fy - y0);
      const v = (i: number, j: number) => g[Math.min(cells, j) * (cells + 1) + Math.min(cells, i)];
      const a = v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx;
      const b = v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx;
      return a * (1 - sy) + b * sy;
    };
  };
  const o1 = octave(3);
  const o2 = octave(7);
  const o3 = octave(15);
  const out: number[] = [];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const riverY = N * (0.5 + 0.18 * Math.sin((x / N) * Math.PI * 2));
      const valley = Math.min(1, Math.abs(y - riverY) / (N * 0.35));
      const n = 0.55 * o1(x, y) + 0.3 * o2(x, y) + 0.15 * o3(x, y);
      out.push(Math.max(0, Math.min(1, 0.65 * valley + 0.35 * n - 0.05 * (x / N))));
    }
  return out;
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}
