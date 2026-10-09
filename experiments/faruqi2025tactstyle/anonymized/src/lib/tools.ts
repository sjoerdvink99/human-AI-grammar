/**
 * Deterministic tool steps from the design (no DOM, unit-tested).
 * tool_1 = terrain processing tool (normalise, blend, paste) — render & mesh live in render.ts / mesh.ts
 * tool_2 = expansion tool
 * tool_3 = conditioning / region tool
 */
import type { Controls, ConditioningPayload, Stroke } from '../shared';
import { type Heightmap, createHeightmap, cloneHeightmap, fbm, minMax, resample, sample } from './heightmap';

export const WORK_SIZE = 128; // r7 resolution
export const NORM_SIZE = 64; // r6 resolution
export const GRID_CELLS = 16; // coarse conditioning grid sent to the model
export const REGION_DIVS = 4; // r15* = 4x4 tiles
export const REGION_MARGIN = 8; // context margin (px of r7) around a region for r19

export interface Region {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** r10 / r19: the conditioning state. `payload` is what the model sees. */
export interface Conditioning {
  frame: Frame; // frame within r7
  payload: ConditioningPayload;
}

// ---------- process 2 ----------

/** [tool_1 modify] r5 -> r6 : normalise elevations to 0..1 and resample to working analysis size */
export function tool1NormalizeResample(r5: Heightmap): Heightmap {
  const r = resample(r5, NORM_SIZE, NORM_SIZE);
  const [lo, hi] = minMax(r);
  const span = hi - lo || 1;
  for (let i = 0; i < r.data.length; i++) r.data[i] = (r.data[i] - lo) / span;
  return r;
}

/** [tool_2 expand] r6 -> r7 : upsample to the working canvas and add seeded fine detail */
export function tool2Expand(r6: Heightmap, seed = 7, detailAmp = 0.04): Heightmap {
  const up = resample(r6, WORK_SIZE, WORK_SIZE);
  const detail = fbm(WORK_SIZE, WORK_SIZE, seed, 3, 16, 0.5);
  for (let i = 0; i < up.data.length; i++) up.data[i] = clamp01(up.data[i] + (detail.data[i] - 0.5) * detailAmp);
  return up;
}

/** Coarse grid of digits 0..9 over a frame of a heightmap. */
export function coarseGrid(hm: Heightmap, frame: Frame, cells = GRID_CELLS): number[][] {
  const rows: number[][] = [];
  for (let gy = 0; gy < cells; gy++) {
    const row: number[] = [];
    for (let gx = 0; gx < cells; gx++) {
      const x = frame.x + ((gx + 0.5) * frame.w) / cells - 0.5;
      const y = frame.y + ((gy + 0.5) * frame.h) / cells - 0.5;
      row.push(Math.max(0, Math.min(9, Math.round(sample(hm, x, y) * 9))));
    }
    rows.push(row);
  }
  return rows;
}

/** Thin a stroke to at most `max` points (keeps the endpoints) so prompts stay compact. */
export function simplifyStrokes(strokes: Stroke[], max = 12): Stroke[] {
  return strokes.map((s) => {
    if (s.points.length <= max) return s;
    const pts: [number, number][] = [];
    for (let i = 0; i < max; i++) pts.push(s.points[Math.round((i * (s.points.length - 1)) / (max - 1))]);
    return { ...s, points: pts };
  });
}

/** [tool_3 modify] r7 + r8 (+r9) -> r10 : conditioning over the whole working canvas */
export function tool3Condition(r7: Heightmap, r8: Stroke[]): Conditioning {
  const frame = { x: 0, y: 0, w: r7.w, h: r7.h };
  return { frame, payload: { grid: coarseGrid(r7, frame), strokes: simplifyStrokes(r8) } };
}

/** [tool_1 modify] r5 + r10 + r11 + r9 -> r12 : blend generated heightmap into the base terrain */
export function tool1Blend(r5: Heightmap, r11: Heightmap, r9: Controls): Heightmap {
  const base = tool1NormalizeResample(r5); // normalised base, same scale as r11
  const baseFull = resample(base, r5.w, r5.h);
  const gen = resample(r11, r5.w, r5.h);
  const out = createHeightmap(r5.w, r5.h);
  for (let i = 0; i < out.data.length; i++) {
    const g = gen.data[i] * r9.heightScale;
    out.data[i] = Math.max(0, baseFull.data[i] * (1 - r9.strength) + g * r9.strength);
  }
  return out;
}

// ---------- process 3 ----------

/** [tool_3 decompose] r7 -> r15* : split the working terrain into regions */
export function tool3Decompose(r7: Heightmap, divs = REGION_DIVS): Region[] {
  const regions: Region[] = [];
  const tw = Math.floor(r7.w / divs), th = Math.floor(r7.h / divs);
  for (let j = 0; j < divs; j++)
    for (let i = 0; i < divs; i++) regions.push({ id: j * divs + i, x: i * tw, y: j * th, w: tw, h: th });
  return regions;
}

/** The crop frame (region + context margin, clipped) used for r19 and for sketching r17. */
export function regionFrame(r7: Heightmap, r16: Region, margin = REGION_MARGIN): Frame {
  const x = Math.max(0, r16.x - margin), y = Math.max(0, r16.y - margin);
  const x2 = Math.min(r7.w, r16.x + r16.w + margin), y2 = Math.min(r7.h, r16.y + r16.h + margin);
  return { x, y, w: x2 - x, h: y2 - y };
}

/** [tool_3 modify] r7 + r16 + r17 (+r18) -> r19 : crop conditioning for the selected region */
export function tool3CropRegion(r7: Heightmap, r16: Region, r17: Stroke[]): Conditioning {
  const frame = regionFrame(r7, r16);
  return { frame, payload: { grid: coarseGrid(r7, frame), strokes: simplifyStrokes(r17) } };
}

/**
 * [tool_1 modify] r19 + r16 + r20 + r18 -> r7 : paste the generated region back into the working terrain
 * with a feathered mask (full strength inside the region, fading to 0 across the context margin).
 * Returns a NEW heightmap; the caller keeps the previous r7 in history.
 */
export function tool1PasteRegion(r7: Heightmap, frame: Frame, r16: Region, r20: Heightmap, r18: Controls): Heightmap {
  const out = cloneHeightmap(r7);
  const gen = resample(r20, frame.w, frame.h);
  // match the generated patch's mean to the existing frame mean at the border to reduce seams
  let borderOld = 0, borderGen = 0, nb = 0;
  for (let y = 0; y < frame.h; y++)
    for (let x = 0; x < frame.w; x++) {
      if (x > 1 && y > 1 && x < frame.w - 2 && y < frame.h - 2) continue;
      borderOld += r7.data[(frame.y + y) * r7.w + frame.x + x];
      borderGen += gen.data[y * frame.w + x] * r18.heightScale;
      nb++;
    }
  const offset = nb ? (borderOld - borderGen) / nb : 0;
  for (let y = 0; y < frame.h; y++)
    for (let x = 0; x < frame.w; x++) {
      const gx = frame.x + x, gy = frame.y + y;
      const dx = Math.max(r16.x - gx, gx - (r16.x + r16.w - 1), 0);
      const dy = Math.max(r16.y - gy, gy - (r16.y + r16.h - 1), 0);
      const d = Math.max(dx, dy);
      const m = REGION_MARGIN > 0 ? Math.max(0, 1 - d / REGION_MARGIN) : d === 0 ? 1 : 0;
      const feather = m * m * (3 - 2 * m);
      const w = feather * r18.strength;
      const idx = gy * r7.w + gx;
      const g = gen.data[y * frame.w + x] * r18.heightScale + offset;
      out.data[idx] = Math.max(0, r7.data[idx] * (1 - w) + g * w);
    }
  return out;
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}
