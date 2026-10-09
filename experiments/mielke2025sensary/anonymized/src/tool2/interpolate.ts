// P2 tool_2 translate: r9_2 (filtered samples) → r10 (interpolated field grid + statistics).
// Inverse-distance weighting on a regular grid; cells farther than `radius` from any sample stay NaN (unknown).
import type { R9Sample, R10Field } from '../state';

export interface GridSpec {
  width: number;
  height: number;
  cellSize: number;
  radius: number;
  power: number;
}

export const DEFAULT_GRID: Omit<GridSpec, 'width' | 'height'> = { cellSize: 1, radius: 3.5, power: 2 };

export function interpolateField(r9_2: R9Sample[], spec: GridSpec): R10Field {
  const cols = Math.ceil(spec.width / spec.cellSize);
  const rows = Math.ceil(spec.height / spec.cellSize);
  const values = new Float32Array(cols * rows).fill(NaN);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let peak: R10Field['peak'] = null;
  for (const s of r9_2) {
    sum += s.value;
    if (s.value < min) min = s.value;
    if (s.value > max) {
      max = s.value;
      peak = { x: s.x, y: s.y, value: s.value };
    }
  }
  if (!r9_2.length) return { cols, rows, cellSize: spec.cellSize, values, min: 0, max: 0, mean: 0, peak: null };

  // bucket samples by cell for a bounded neighbourhood search
  const buckets = new Map<number, R9Sample[]>();
  const key = (c: number, r: number) => r * cols + c;
  for (const s of r9_2) {
    const k = key(Math.floor(s.x / spec.cellSize), Math.floor(s.y / spec.cellSize));
    (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(s);
  }
  const reach = Math.ceil(spec.radius / spec.cellSize);
  const r2max = spec.radius * spec.radius;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) * spec.cellSize;
      const cy = (r + 0.5) * spec.cellSize;
      let wsum = 0;
      let vsum = 0;
      for (let dr = -reach; dr <= reach; dr++)
        for (let dc = -reach; dc <= reach; dc++) {
          const b = buckets.get(key(c + dc, r + dr));
          if (!b || c + dc < 0 || c + dc >= cols) continue;
          for (const s of b) {
            const d2 = (s.x - cx) ** 2 + (s.y - cy) ** 2;
            if (d2 > r2max) continue;
            const w = 1 / Math.pow(Math.max(d2, 0.01), spec.power / 2);
            wsum += w;
            vsum += w * s.value;
          }
        }
      if (wsum > 0) values[r * cols + c] = vsum / wsum;
    }
  return { cols, rows, cellSize: spec.cellSize, values, min, max, mean: sum / r9_2.length, peak };
}
