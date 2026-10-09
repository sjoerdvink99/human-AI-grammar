/**
 * Built-in sample training data for process 1 (r2* terrains paired with r3* sketches).
 * Each pair is synthesised from random strokes, so the sketch really produced the terrain.
 * Users can replace these with their own uploads.
 */
import type { Stroke } from '../shared';
import { createHeightmap, fbm, heightmapToGrayDataUrl, minMax, mulberry32, type Heightmap } from './heightmap';
import { sketchToPng } from './render';

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToStroke(px: number, py: number, s: Stroke) {
  if (s.points.length === 1) return Math.hypot(px - s.points[0][0], py - s.points[0][1]);
  let d = Infinity;
  for (let i = 1; i < s.points.length; i++)
    d = Math.min(d, distToSegment(px, py, ...s.points[i - 1], ...s.points[i]));
  return d;
}

function randomPolyline(rnd: () => number, n = 4): [number, number][] {
  let x = 0.1 + rnd() * 0.8, y = 0.1 + rnd() * 0.8;
  const ang0 = rnd() * Math.PI * 2;
  const pts: [number, number][] = [[x, y]];
  let ang = ang0;
  for (let i = 0; i < n; i++) {
    ang += (rnd() - 0.5) * 1.2;
    x = Math.max(0.03, Math.min(0.97, x + Math.cos(ang) * 0.18));
    y = Math.max(0.03, Math.min(0.97, y + Math.sin(ang) * 0.18));
    pts.push([x, y]);
  }
  return pts;
}

export function strokesToTerrain(strokes: Stroke[], size: number, seed: number, ruggedness = 0.5): Heightmap {
  const hm = createHeightmap(size, size);
  const noise = fbm(size, size, seed, 6, 4, 0.55);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const px = x / size, py = y / size;
      let v = 0.3 + (noise.data[y * size + x] - 0.5) * 0.5 * ruggedness;
      for (const s of strokes) {
        const d = distToStroke(px, py, s);
        if (s.kind === 'ridge') v += 0.45 * Math.exp(-(d * d) / 0.006) * (0.7 + noise.data[y * size + x] * 0.6);
        if (s.kind === 'valley') v -= 0.25 * Math.exp(-(d * d) / 0.01);
        if (s.kind === 'river') v -= 0.18 * Math.exp(-(d * d) / 0.0006);
        if (s.kind === 'peak') v += 0.6 * Math.exp(-(d * d) / 0.004);
      }
      hm.data[y * size + x] = v;
    }
  const [lo, hi] = minMax(hm);
  for (let i = 0; i < hm.data.length; i++) hm.data[i] = (hm.data[i] - lo) / (hi - lo || 1);
  return hm;
}

export function randomStrokes(seed: number): Stroke[] {
  const rnd = mulberry32(seed);
  const strokes: Stroke[] = [];
  const nR = 1 + Math.floor(rnd() * 2);
  for (let i = 0; i < nR; i++) strokes.push({ kind: 'ridge', points: randomPolyline(rnd) });
  if (rnd() < 0.7) strokes.push({ kind: 'valley', points: randomPolyline(rnd, 3) });
  if (rnd() < 0.8) strokes.push({ kind: 'river', points: randomPolyline(rnd, 5) });
  const nP = Math.floor(rnd() * 3);
  for (let i = 0; i < nP; i++) strokes.push({ kind: 'peak', points: [[0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7]] });
  return strokes;
}

export function makeSampleDataset(count = 4, baseSeed = 11): { terrains: string[]; sketches: string[] } {
  const terrains: string[] = [], sketches: string[] = [];
  for (let k = 0; k < count; k++) {
    const strokes = randomStrokes(baseSeed + k * 97);
    sketches.push(sketchToPng(strokes, 256));
    terrains.push(heightmapToGrayDataUrl(strokesToTerrain(strokes, 128, baseSeed + k, 0.6)));
  }
  return { terrains, sketches };
}
