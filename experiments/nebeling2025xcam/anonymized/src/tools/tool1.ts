// tool_1 — deterministic operations of the design (select, modify, extract,
// execute, assign). `translate` steps live in src/render/render.ts.
// Every function is pure (except the canvas `execute` steps of P10).

import { elevAt } from '../data/terrain';
import type {
  Bookmark,
  BookmarkQuery,
  BookmarkScore,
  BookmarkSelection,
  BrushSelection,
  CommandSelection,
  ContourSet,
  ControlPoint,
  Feature,
  NavigationGesture,
  PointInstruction,
  Reading,
  ReadingSelection,
  Rect,
  RegionSelection,
  Registration,
  Terrain,
  ViewSettingsInstruction,
  ViewSpec,
} from '../design/types';
import { COLORMAPS } from '../design/types';

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 16;
const clampZoom = (z: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

export function normRect(r: Rect): Rect {
  return {
    x0: Math.min(r.x0, r.x1),
    y0: Math.min(r.y0, r.y1),
    x1: Math.max(r.x0, r.x1),
    y1: Math.max(r.y0, r.y1),
  };
}

/** Zoom level at which a rect (terrain coords) fills the view (zoom 1 = whole terrain fits). */
export function zoomToFit(t: Terrain, r: Rect, margin = 1.15): number {
  const w = Math.max(2, r.x1 - r.x0) * margin;
  const h = Math.max(2, r.y1 - r.y0) * margin;
  return clampZoom(Math.min(t.width / w, t.height / h));
}

/** Visible extent of a view spec in terrain coords (view aspect = terrain aspect). */
export function viewExtent(t: Terrain, v: { cx: number; cy: number; zoom: number }): Rect {
  const hw = t.width / v.zoom / 2;
  const hh = t.height / v.zoom / 2;
  return { x0: v.cx - hw, y0: v.cy - hh, x1: v.cx + hw, y1: v.cy + hh };
}

// ───────────────────────── P1: [tool_1 modify] r2_1 + r3_1 → r2_2
export function applySettings(spec: ViewSpec, r3: ViewSettingsInstruction): ViewSpec {
  return {
    ...spec,
    zoom: clampZoom(r3.zoom),
    colormap: r3.colormap,
    hillshade: r3.hillshade,
    contours: r3.contours,
    showSites: r3.showSites,
    exaggeration: Math.max(0.1, Math.min(10, r3.exaggeration)),
    origin: 'P1 settings',
  };
}

// ───────────────────────── P2: [tool_1 modify] r2_1 + r5_1 → r2_3
export function zoomToSelection(t: Terrain, spec: ViewSpec, r5: BrushSelection): ViewSpec {
  const r = normRect(r5);
  return {
    ...spec,
    cx: (r.x0 + r.x1) / 2,
    cy: (r.y0 + r.y1) / 2,
    zoom: zoomToFit(t, r),
    highlight: { bbox: r, label: 'Brushed region' },
    focusSiteId: null,
    origin: 'P2 brush',
  };
}

// ───────────────────────── P3: [tool_1 select] r6_1 → r7_1
/**
 * Grow a landform region from the indicated point: if the point sits above its
 * neighbourhood mean it is treated as part of a peak (connected cells at or
 * above the point's elevation), otherwise as part of a basin (cells at or below).
 */
export function selectRegionAt(t: Terrain, r6: PointInstruction, radius = 6): RegionSelection | null {
  const sx = Math.round(r6.x);
  const sy = Math.round(r6.y);
  if (sx < 0 || sy < 0 || sx >= t.width || sy >= t.height) return null;
  const seedElev = t.elevation[sy * t.width + sx];
  let sum = 0;
  let n = 0;
  for (let y = sy - radius; y <= sy + radius; y++)
    for (let x = sx - radius; x <= sx + radius; x++)
      if (x >= 0 && y >= 0 && x < t.width && y < t.height) {
        sum += t.elevation[y * t.width + x];
        n++;
      }
  const kind: 'peak' | 'basin' = seedElev >= sum / n ? 'peak' : 'basin';
  const inside = kind === 'peak' ? (e: number) => e >= seedElev : (e: number) => e <= seedElev;
  const mask = new Uint8Array(t.width * t.height);
  const stack = [sy * t.width + sx];
  mask[stack[0]] = 1;
  let cells = 0;
  let x0 = sx, y0 = sy, x1 = sx, y1 = sy;
  while (stack.length) {
    const i = stack.pop()!;
    cells++;
    const x = i % t.width;
    const y = (i - x) / t.width;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    const nb = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of nb) {
      if (nx < 0 || ny < 0 || nx >= t.width || ny >= t.height) continue;
      const j = ny * t.width + nx;
      if (!mask[j] && inside(t.elevation[j])) {
        mask[j] = 1;
        stack.push(j);
      }
    }
  }
  return { kind, bbox: { x0, y0, x1: x1 + 1, y1: y1 + 1 }, mask, cells, seedElev };
}

// ───────────────────────── P3: [tool_1 modify] r2_1 + r7_1 → r2_4
export function focusRegion(t: Terrain, spec: ViewSpec, r7: RegionSelection): ViewSpec {
  const b = r7.bbox;
  return {
    ...spec,
    cx: (b.x0 + b.x1) / 2,
    cy: (b.y0 + b.y1) / 2,
    zoom: zoomToFit(t, b, 1.3),
    highlight: {
      bbox: b,
      mask: r7.mask,
      label: `${r7.kind === 'peak' ? 'Rise' : 'Basin'} ${r7.kind === 'peak' ? '≥' : '≤'} ${Math.round(r7.seedElev)} m · ${(
        (r7.cells * t.cellSize * t.cellSize) /
        1e6
      ).toFixed(2)} km²`,
    },
    focusSiteId: null,
    origin: 'P3 landform',
  };
}

// ───────────────────────── P4: [tool_1 extract] r9_1 → r10_1
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, twice: 2, double: 2 };

/** Rule-based parser from a transcript to a command record. Returns null when nothing matches. */
export function extractCommand(r9: string, t: Terrain): CommandSelection | null {
  const s = r9.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const num = (() => {
    const m = s.match(/\b(\d+(?:\.\d+)?)\b/);
    if (m) return parseFloat(m[1]);
    for (const [w, v] of Object.entries(NUMBER_WORDS)) if (new RegExp(`\\b${w}\\b`).test(s)) return v;
    return undefined;
  })();

  if (/\b(reset|start over|home|whole (map|region)|show everything)\b/.test(s)) return { action: 'reset' };

  for (const site of t.sites) {
    if (s.includes(site.name.toLowerCase())) return { action: 'go-to-site', target: site.id };
  }
  if (/\b(highest|tallest|peak|summit|top)\b/.test(s)) return { action: 'go-to-highest' };
  if (/\b(lowest|deepest|bottom)\b/.test(s)) return { action: 'go-to-lowest' };

  for (const cm of COLORMAPS) {
    if (new RegExp(`\\b${cm}\\b`).test(s) || (cm === 'grayscale' && /\b(grey|gray|greyscale|black and white)\b/.test(s)))
      return { action: 'set-colormap', target: cm };
  }

  const layer = /\bcontour/.test(s) ? 'contours' : /\b(hillshade|shading|shade|relief)\b/.test(s) ? 'hillshade' : /\b(sites?|labels?|towns?|markers?)\b/.test(s) ? 'showSites' : null;
  if (layer) {
    const off = /\b(hide|off|remove|disable|without)\b/.test(s);
    return { action: 'toggle-layer', target: layer, on: !off };
  }

  if (/\b(zoom in|closer|enlarge|magnify)\b/.test(s)) return { action: 'zoom-in', amount: num ?? 2 };
  if (/\b(zoom out|further|farther|wider|back out)\b/.test(s)) return { action: 'zoom-out', amount: num ?? 2 };

  const dir = s.match(/\b(north|south|east|west|up|down|left|right)\b/);
  if (dir && /\b(pan|move|go|scroll|shift|look)\b/.test(s)) {
    const map = { up: 'north', down: 'south', left: 'west', right: 'east' } as const;
    const d = (map as Record<string, 'north' | 'south' | 'east' | 'west'>)[dir[1]] ?? (dir[1] as 'north' | 'south' | 'east' | 'west');
    return { action: 'pan', direction: d, amount: num ?? 0.25 };
  }
  return null;
}

export function highestCell(t: Terrain): { x: number; y: number } {
  let best = 0;
  for (let i = 1; i < t.elevation.length; i++) if (t.elevation[i] > t.elevation[best]) best = i;
  return { x: best % t.width, y: Math.floor(best / t.width) };
}
export function lowestCell(t: Terrain): { x: number; y: number } {
  let best = 0;
  for (let i = 1; i < t.elevation.length; i++) if (t.elevation[i] < t.elevation[best]) best = i;
  return { x: best % t.width, y: Math.floor(best / t.width) };
}

// ───────────────────────── P4: [tool_1 modify] r2_1 + r10_1 → r2_5
export function applyCommand(t: Terrain, spec: ViewSpec, r10: CommandSelection, initial: ViewSpec): ViewSpec {
  const base = { ...spec, origin: 'P4 voice' };
  switch (r10.action) {
    case 'reset':
      return { ...initial, origin: 'P4 voice' };
    case 'zoom-in':
      return { ...base, zoom: clampZoom(spec.zoom * (r10.amount ?? 2)) };
    case 'zoom-out':
      return { ...base, zoom: clampZoom(spec.zoom / (r10.amount ?? 2)) };
    case 'pan': {
      const ext = viewExtent(t, spec);
      const f = r10.amount && r10.amount < 1 ? r10.amount : 0.25;
      const dx = r10.direction === 'east' ? 1 : r10.direction === 'west' ? -1 : 0;
      const dy = r10.direction === 'south' ? 1 : r10.direction === 'north' ? -1 : 0;
      return { ...base, cx: spec.cx + dx * f * (ext.x1 - ext.x0), cy: spec.cy + dy * f * (ext.y1 - ext.y0) };
    }
    case 'go-to-site': {
      const site = t.sites.find((s) => s.id === r10.target);
      if (!site) return spec;
      return { ...base, cx: site.x, cy: site.y, zoom: Math.max(spec.zoom, 4), focusSiteId: site.id, highlight: null };
    }
    case 'go-to-highest':
    case 'go-to-lowest': {
      const c = r10.action === 'go-to-highest' ? highestCell(t) : lowestCell(t);
      const e = elevAt(t, c.x, c.y);
      return {
        ...base,
        cx: c.x,
        cy: c.y,
        zoom: Math.max(spec.zoom, 4),
        focusSiteId: null,
        highlight: { bbox: { x0: c.x - 3, y0: c.y - 3, x1: c.x + 3, y1: c.y + 3 }, label: `${r10.action === 'go-to-highest' ? 'Highest' : 'Lowest'} point · ${Math.round(e)} m` },
      };
    }
    case 'set-colormap':
      return { ...base, colormap: r10.target as ViewSpec['colormap'] };
    case 'toggle-layer':
      return { ...base, [r10.target as 'contours' | 'hillshade' | 'showSites']: r10.on ?? true };
  }
}

// ───────────────────────── P5: [tool_1 execute] r2_1 + r11_1 → r2_6
export function executeNavigation(t: Terrain, spec: ViewSpec, r11: NavigationGesture): ViewSpec {
  let { cx, cy } = spec;
  cx -= r11.dx;
  cy -= r11.dy;
  let zoom = spec.zoom;
  if (r11.zoomFactor !== 1) {
    const nz = clampZoom(spec.zoom * r11.zoomFactor);
    const k = spec.zoom / nz;
    // Keep the anchor point fixed on screen.
    cx = r11.anchorX + (cx - r11.anchorX) * k;
    cy = r11.anchorY + (cy - r11.anchorY) * k;
    zoom = nz;
  }
  cx = Math.max(0, Math.min(t.width, cx));
  cy = Math.max(0, Math.min(t.height, cy));
  return { ...spec, cx, cy, zoom, origin: 'P5 navigate' };
}

// ───────────────────────── P6: [tool_1 select] r12_1* → r13_1
export function selectReading(r12: Reading[], criterion: 'max' | 'min'): ReadingSelection | null {
  if (!r12.length) return null;
  const pick = r12.reduce((a, b) => (criterion === 'max' ? (b.value > a.value ? b : a) : b.value < a.value ? b : a));
  return { siteId: pick.siteId, value: pick.value, criterion };
}

// ───────────────────────── P6: [tool_1 modify] r2_1 + r13_1 → r2_7
export function focusSite(t: Terrain, spec: ViewSpec, r13: ReadingSelection): ViewSpec {
  const site = t.sites.find((s) => s.id === r13.siteId);
  if (!site) return spec;
  return {
    ...spec,
    cx: site.x,
    cy: site.y,
    zoom: Math.max(spec.zoom, 4),
    focusSiteId: site.id,
    highlight: null,
    origin: `P6 ${r13.criterion} reading`,
  };
}

// ───────────────────────── P7: [tool_1 assign] r14_1* + r15_1* → r16_1*
export function assignScores(t: Terrain, r14: Bookmark[], r15: Feature[]): BookmarkScore[] {
  return r14.map((b) => {
    const ext = viewExtent(t, b);
    const halfDiag = Math.hypot(ext.x1 - ext.x0, ext.y1 - ext.y0) / 2;
    let score = 0;
    const covered: string[] = [];
    for (const f of r15) {
      const site = t.sites.find((s) => s.id === f.siteId);
      if (!site) continue;
      if (site.x < ext.x0 || site.x > ext.x1 || site.y < ext.y0 || site.y > ext.y1) continue;
      covered.push(site.id);
      const centrality = 1 - 0.5 * (Math.hypot(site.x - b.cx, site.y - b.cy) / halfDiag);
      score += f.weight * centrality;
    }
    // Reward detail: a closer view of the same features is more informative.
    score *= Math.pow(b.zoom, 1.2);
    return { bookmarkId: b.id, score: Math.round(score * 100) / 100, covered };
  });
}

// ───────────────────────── P7: [tool_1 select] r16_1* → r17_1  and r14_2* → r18_1
export function selectBest(scores: { bookmarkId: string; score: number }[], reason: string): BookmarkSelection | null {
  if (!scores.length) return null;
  const best = scores.reduce((a, b) => (b.score > a.score ? b : a));
  return { bookmarkId: best.bookmarkId, reason: `${reason} (score ${best.score})` };
}

// ───────────────────────── P7: [tool_1 modify] r14_1* + r17_1 → r14_2*
/** Attach scores to every bookmark and recentre the selected one on the weighted centroid of the features it covers. */
export function refineBookmarks(t: Terrain, r14: Bookmark[], r17: BookmarkSelection, r16: BookmarkScore[], r15: Feature[]): Bookmark[] {
  return r14.map((b) => {
    const s = r16.find((x) => x.bookmarkId === b.id);
    const withScore = { ...b, score: s?.score };
    if (b.id !== r17.bookmarkId || !s || !s.covered.length) return withScore;
    let wx = 0, wy = 0, w = 0;
    const pts = s.covered.map((id) => t.sites.find((x) => x.id === id)!);
    for (const p of pts) {
      const fw = r15.find((f) => f.siteId === p.id)?.weight ?? 1;
      wx += p.x * fw;
      wy += p.y * fw;
      w += fw;
    }
    const bbox = pts.reduce(
      (r, p) => ({ x0: Math.min(r.x0, p.x), y0: Math.min(r.y0, p.y), x1: Math.max(r.x1, p.x), y1: Math.max(r.y1, p.y) }),
      { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
    );
    const cx = wx / w;
    const cy = wy / w;
    // Zoom so all covered features stay in view around the new centre.
    const span = { x0: cx - Math.max(cx - bbox.x0, bbox.x1 - cx), x1: cx + Math.max(cx - bbox.x0, bbox.x1 - cx), y0: cy - Math.max(cy - bbox.y0, bbox.y1 - cy), y1: cy + Math.max(cy - bbox.y0, bbox.y1 - cy) };
    const zoom = Math.max(b.zoom, zoomToFit(t, span, 1.4));
    const refined = { ...b, cx, cy, zoom: Math.min(zoom, 8), refined: true, name: b.name.endsWith('(refined)') ? b.name : `${b.name} (refined)` };
    const [rs] = assignScores(t, [refined], r15);
    return { ...refined, score: rs.score };
  });
}

// ───────────────────────── P9: [tool_1 select] r14_1* + r21_1 → r18_2
export function queryBookmarks(t: Terrain, r14: Bookmark[], r21: BookmarkQuery): BookmarkSelection | null {
  const text = r21.text.trim().toLowerCase();
  const matches = r14.filter((b) => {
    if (text && !b.name.toLowerCase().includes(text)) return false;
    if (b.zoom < r21.minZoom) return false;
    if (r21.mustContainSiteId) {
      const site = t.sites.find((s) => s.id === r21.mustContainSiteId);
      const e = viewExtent(t, b);
      if (!site || site.x < e.x0 || site.x > e.x1 || site.y < e.y0 || site.y > e.y1) return false;
    }
    return true;
  });
  if (!matches.length) return null;
  // Prefer the closest (most detailed) match; ties → first in list.
  const best = matches.reduce((a, b) => (b.zoom > a.zoom ? b : a));
  return { bookmarkId: best.id, reason: `${matches.length} match${matches.length > 1 ? 'es' : ''}; most detailed chosen` };
}

// ───────────────────────── P11: [tool_1 extract] r1_1 → r24_1  (marching squares)
export function extractContours(t: Terrain, interval: number): ContourSet {
  const levels: number[] = [];
  const start = Math.ceil(t.minElev / interval) * interval;
  for (let l = start; l <= t.maxElev; l += interval) levels.push(l);
  const segments: ContourSet['segments'] = [];
  const E = (x: number, y: number) => t.elevation[y * t.width + x];
  for (const level of levels) {
    for (let y = 0; y < t.height - 1; y++) {
      for (let x = 0; x < t.width - 1; x++) {
        const a = E(x, y), b = E(x + 1, y), c = E(x + 1, y + 1), d = E(x, y + 1);
        const idx = (a >= level ? 8 : 0) | (b >= level ? 4 : 0) | (c >= level ? 2 : 0) | (d >= level ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const lerp = (v0: number, v1: number) => (level - v0) / (v1 - v0);
        const top = { x: x + lerp(a, b), y };
        const right = { x: x + 1, y: y + lerp(b, c) };
        const bottom = { x: x + lerp(d, c), y: y + 1 };
        const left = { x, y: y + lerp(a, d) };
        const add = (p: { x: number; y: number }, q: { x: number; y: number }) => segments.push({ level, x0: p.x, y0: p.y, x1: q.x, y1: q.y });
        switch (idx) {
          case 1: case 14: add(left, bottom); break;
          case 2: case 13: add(bottom, right); break;
          case 3: case 12: add(left, right); break;
          case 4: case 11: add(top, right); break;
          case 6: case 9: add(top, bottom); break;
          case 7: case 8: add(left, top); break;
          case 5: add(left, top); add(bottom, right); break;
          case 10: add(top, right); add(left, bottom); break;
        }
      }
    }
  }
  return { levels, segments };
}

// ───────────────────────── P12: [tool_1 modify] r26_1 + r27_1 → r28_1  (least-squares affine)
function solve3(m: number[][], v: number[]): number[] | null {
  // Cramer's rule for a 3×3 system.
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const D = det(m);
  if (Math.abs(D) < 1e-9) return null;
  return [0, 1, 2].map((col) => det(m.map((row, i) => row.map((x, j) => (j === col ? v[i] : x)))) / D);
}

export function modifyRegistration(r27: ControlPoint[], opacity = 0.6): Registration | null {
  if (r27.length < 3) return null;
  // Normal equations for [u v 1]·[a b c]ᵀ = X and [u v 1]·[d e f]ᵀ = Y
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const bx = [0, 0, 0];
  const by = [0, 0, 0];
  for (const p of r27) {
    const r = [p.img.x, p.img.y, 1];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) A[i][j] += r[i] * r[j];
      bx[i] += r[i] * p.terrain.x;
      by[i] += r[i] * p.terrain.y;
    }
  }
  const sx = solve3(A, bx);
  const sy = solve3(A, by);
  if (!sx || !sy) return null;
  const [a, b, c] = sx;
  const [d, e, f] = sy;
  let res = 0;
  for (const p of r27) {
    res += Math.hypot(a * p.img.x + b * p.img.y + c - p.terrain.x, d * p.img.x + e * p.img.y + f - p.terrain.y);
  }
  return { a, b, c, d, e, f, opacity, residual: res / r27.length };
}

// ───────────────────────── P10: [tool_1 execute] r4_1 → r22_1 → r23_1
/** Step 1: print filter — contrast stretch + unsharp mask. */
export function executeFilter(src: HTMLCanvasElement): HTMLCanvasElement {
  const w = src.width, h = src.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const orig = new Uint8ClampedArray(d);
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const l = (orig[i] + orig[i + 1] + orig[i + 2]) / 3;
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }
  const k = hi > lo ? 255 / (hi - lo) : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        let blur = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            blur += orig[(yy * w + xx) * 4 + ch];
            n++;
          }
        const v = orig[i + ch];
        const sharp = v + 0.8 * (v - blur / n);
        d[i + ch] = (sharp - lo) * k;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

/** Step 2: compose — frame, title, scale bar, north arrow, elevation legend. */
export function executeCompose(
  filtered: HTMLCanvasElement,
  t: Terrain,
  spec: ViewSpec,
  legend: (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void,
  title = 'System X — terrain view',
): HTMLCanvasElement {
  const pad = 24, footer = 70, header = 40;
  const out = document.createElement('canvas');
  out.width = filtered.width + pad * 2;
  out.height = filtered.height + header + footer;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fbfaf6';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.fillStyle = '#222';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText(title, pad, 27);
  ctx.drawImage(filtered, pad, header);
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 1;
  ctx.strokeRect(pad - 0.5, header - 0.5, filtered.width + 1, filtered.height + 1);
  // scale bar
  const ext = viewExtent(t, spec);
  const metresPerPx = ((ext.x1 - ext.x0) * t.cellSize) / filtered.width;
  const nice = [100, 200, 500, 1000, 2000, 5000, 10000];
  const target = metresPerPx * 120;
  const len = nice.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  const px = len / metresPerPx;
  const by = header + filtered.height + 30;
  ctx.fillStyle = '#222';
  ctx.fillRect(pad, by, px, 5);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(len >= 1000 ? `${len / 1000} km` : `${len} m`, pad, by + 20);
  // north arrow
  const nx = pad + px + 40;
  ctx.beginPath();
  ctx.moveTo(nx, by - 12);
  ctx.lineTo(nx - 6, by + 6);
  ctx.lineTo(nx + 6, by + 6);
  ctx.closePath();
  ctx.fill();
  ctx.fillText('N', nx - 4, by + 22);
  // legend
  legend(ctx, out.width - pad - 220, by - 6, 220, 12);
  ctx.fillText(`${Math.round(t.minElev)} m`, out.width - pad - 220, by + 22);
  const maxLabel = `${Math.round(t.maxElev)} m`;
  ctx.fillText(maxLabel, out.width - pad - ctx.measureText(maxLabel).width, by + 22);
  return out;
}
