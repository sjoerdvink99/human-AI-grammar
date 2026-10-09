// Deterministic translations shared by server and client.
import { GRID, IMAGE_SIZE, type CooccurrenceView, type LabelStatistics, type MaskData } from './types.ts';

/** [tool translate] label_statistics -> cooccurrence_view */
export function translateCooccurrence(stats: LabelStatistics): CooccurrenceView {
  const n = stats.labelNames.length;
  const maxCount = Math.max(1, ...stats.perLabel.map((p) => p.count));
  let maxOff = 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) maxOff = Math.max(maxOff, stats.cooccurrence[i][j]);
  const cells: CooccurrenceView['cells'] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const count = stats.cooccurrence[i][j];
      const rowCount = stats.cooccurrence[i][i] || 1;
      cells.push({
        row: i,
        col: j,
        count,
        conditional: count / rowCount, // P(col | row)
        intensity: i === j ? count / maxCount : count / maxOff,
      });
    }
  return {
    labels: stats.labelNames,
    cells,
    bars: stats.perLabel.map((p) => ({ label: p.label, count: p.count, width: p.count / maxCount })),
    maxCount,
  };
}

// ---- patch geometry ---------------------------------------------------------
// The classifier sees the image average-pooled to 32×32 and scores 8×8 patches with stride 4,
// which is a 7×7 grid. In 64×64 display space each patch covers 16×16 pixels at stride 8.
export const PATCH_PX = 16;
export const STRIDE_PX = 8;

/** Upsample a GRID×GRID evidence grid to IMAGE_SIZE×IMAGE_SIZE by averaging covering patches. */
export function gridToPixels(grid: number[]): Float32Array {
  const out = new Float32Array(IMAGE_SIZE * IMAGE_SIZE);
  const cnt = new Float32Array(IMAGE_SIZE * IMAGE_SIZE);
  for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
      const v = grid[gy * GRID + gx];
      for (let y = gy * STRIDE_PX; y < gy * STRIDE_PX + PATCH_PX; y++)
        for (let x = gx * STRIDE_PX; x < gx * STRIDE_PX + PATCH_PX; x++) {
          out[y * IMAGE_SIZE + x] += v;
          cnt[y * IMAGE_SIZE + x] += 1;
        }
    }
  for (let i = 0; i < out.length; i++) out[i] /= cnt[i] || 1;
  return out;
}

/** Fraction of each patch covered by the mask (GRID*GRID values in [0,1]). */
export function maskToPatchCoverage(mask: Uint8Array): number[] {
  const cov: number[] = [];
  for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
      let s = 0;
      for (let y = gy * STRIDE_PX; y < gy * STRIDE_PX + PATCH_PX; y++)
        for (let x = gx * STRIDE_PX; x < gx * STRIDE_PX + PATCH_PX; x++) s += mask[y * IMAGE_SIZE + x] ? 1 : 0;
      cov.push(s / (PATCH_PX * PATCH_PX));
    }
  return cov;
}

/** Share of positive evidence that falls inside the mask. */
export function insideFraction(grid: number[], coverage: number[]): number | null {
  let tot = 0;
  let inside = 0;
  for (let i = 0; i < grid.length; i++) {
    const v = Math.max(0, grid[i]);
    tot += v;
    inside += v * coverage[i];
  }
  return tot > 1e-9 ? inside / tot : null;
}

export function encodeMask(mask: Uint8Array): MaskData {
  let s = '';
  for (let i = 0; i < mask.length; i++) s += String.fromCharCode(mask[i] ? 1 : 0);
  return btoa(s);
}

export function decodeMask(data: MaskData): Uint8Array {
  const s = atob(data);
  const out = new Uint8Array(IMAGE_SIZE * IMAGE_SIZE);
  for (let i = 0; i < out.length && i < s.length; i++) out[i] = s.charCodeAt(i) ? 1 : 0;
  return out;
}

export function maskArea(mask: Uint8Array): number {
  let s = 0;
  for (const v of mask) s += v;
  return s;
}
