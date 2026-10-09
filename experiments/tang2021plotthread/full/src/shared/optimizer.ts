// The design's *tool*: a deterministic, constraint-based storyline layout optimizer.
// Stage 1 orders groups and characters per time step (barycentric sweeps, minimizing crossings,
// with "order" constraints enforced). Stage 2 assigns y positions (keeping scene groups tight,
// straightening lines, honoring "bend", "straighten" and "space" constraints) by repeated
// weighted isotonic projection. Sketch reshapes are applied last.

import type { Layout, LayoutConstraint, LayoutMetrics, SketchReshape, StoryScript } from './types.ts';
import { timeSteps } from './script.ts';
import { applyReshapes } from './sketch.ts';

export const INNER_GAP = 20;
export const GROUP_GAP = 60;
export const COL = 84;
export const SEG = 36;

export const xOf = (t: number) => t * COL;

interface Frame {
  /** groups per time index, each a list of character ids */
  groups: string[][][];
  scenes: (string | null)[][];
  alive: Record<string, [number, number]>;
  T: number;
}

function buildFrame(script: StoryScript): Frame {
  const times = timeSteps(script);
  const T = times.length;
  const idx = new Map(times.map((t, i) => [t, i]));
  const alive: Record<string, [number, number]> = {};
  for (const s of script.scenes) {
    const ti = idx.get(s.time)!;
    for (const c of s.characters) {
      const a = alive[c];
      alive[c] = a ? [Math.min(a[0], ti), Math.max(a[1], ti)] : [ti, ti];
    }
  }
  const groups: string[][][] = [];
  const scenes: (string | null)[][] = [];
  for (let t = 0; t < T; t++) {
    const g: string[][] = [];
    const sc: (string | null)[] = [];
    const inScene = new Set<string>();
    for (const s of script.scenes) {
      if (s.time !== times[t]) continue;
      g.push([...s.characters]);
      sc.push(s.id);
      s.characters.forEach((c) => inScene.add(c));
    }
    for (const ch of script.characters) {
      const a = alive[ch.id];
      if (a && a[0] <= t && t <= a[1] && !inScene.has(ch.id)) {
        g.push([ch.id]);
        sc.push(null);
      }
    }
    groups.push(g);
    scenes.push(sc);
  }
  return { groups, scenes, alive, T };
}

function rankOf(groups: string[][]): Map<string, number> {
  const m = new Map<string, number>();
  let r = 0;
  for (const g of groups) for (const c of g) m.set(c, r++);
  return m;
}

function inversions(a: Map<string, number>, b: Map<string, number>): number {
  const common = [...a.keys()].filter((c) => b.has(c));
  let n = 0;
  for (let i = 0; i < common.length; i++)
    for (let j = i + 1; j < common.length; j++) {
      const d1 = a.get(common[i])! - a.get(common[j])!;
      const d2 = b.get(common[i])! - b.get(common[j])!;
      if (d1 * d2 < 0) n++;
    }
  return n;
}

function applyOrderConstraints(groups: string[][], scenes: (string | null)[], t: number, cons: LayoutConstraint[]) {
  for (let pass = 0; pass < 3; pass++) {
    for (const c of cons) {
      if (c.type !== 'order' || t < c.t0 || t > c.t1) continue;
      const ga = groups.findIndex((g) => g.includes(c.above));
      const gb = groups.findIndex((g) => g.includes(c.below));
      if (ga < 0 || gb < 0) continue;
      if (ga === gb) {
        const g = groups[ga];
        const ia = g.indexOf(c.above);
        const ib = g.indexOf(c.below);
        if (ia > ib) {
          g.splice(ia, 1);
          g.splice(ib, 0, c.above);
        }
      } else if (ga > gb) {
        const [g] = groups.splice(ga, 1);
        const [s] = scenes.splice(ga, 1);
        groups.splice(gb, 0, g);
        scenes.splice(gb, 0, s);
      }
    }
  }
}

function sweepOrder(frame: Frame, cons: LayoutConstraint[]): { groups: string[][][]; scenes: (string | null)[][] } {
  const groups = frame.groups.map((gs) => gs.map((g) => [...g]));
  const scenes = frame.scenes.map((s) => [...s]);
  const T = frame.T;
  const total = () => {
    let n = 0;
    for (let t = 0; t + 1 < T; t++) n += inversions(rankOf(groups[t]), rankOf(groups[t + 1]));
    return n;
  };
  const sortBy = (t: number, ref: Map<string, number>) => {
    const own = rankOf(groups[t]);
    const key = (c: string) => (ref.has(c) ? ref.get(c)! : own.get(c)! + 0.01);
    for (const g of groups[t]) g.sort((a, b) => key(a) - key(b));
    const order = groups[t].map((g, i) => ({ g, s: scenes[t][i], k: g.reduce((acc, c) => acc + key(c), 0) / g.length }));
    order.sort((a, b) => a.k - b.k);
    groups[t] = order.map((o) => o.g);
    scenes[t] = order.map((o) => o.s);
    applyOrderConstraints(groups[t], scenes[t], t, cons);
  };
  for (let t = 0; t < T; t++) applyOrderConstraints(groups[t], scenes[t], t, cons);
  let best = { g: groups.map((gs) => gs.map((g) => [...g])), s: scenes.map((s) => [...s]), n: total() };
  for (let round = 0; round < 6; round++) {
    for (let t = 1; t < T; t++) sortBy(t, rankOf(groups[t - 1]));
    let n = total();
    if (n < best.n) best = { g: groups.map((gs) => gs.map((g) => [...g])), s: scenes.map((s) => [...s]), n };
    for (let t = T - 2; t >= 0; t--) sortBy(t, rankOf(groups[t + 1]));
    n = total();
    if (n < best.n) best = { g: groups.map((gs) => gs.map((g) => [...g])), s: scenes.map((s) => [...s]), n };
  }
  return { groups: best.g, scenes: best.s };
}

/** Weighted isotonic regression (pool adjacent violators): non-decreasing fit of z with weights w. */
function isotonic(z: number[], w: number[]): number[] {
  const blocks: { v: number; w: number; n: number }[] = [];
  for (let i = 0; i < z.length; i++) {
    blocks.push({ v: z[i], w: w[i], n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].v > blocks[blocks.length - 1].v) {
      const b = blocks.pop()!;
      const a = blocks.pop()!;
      const ww = a.w + b.w;
      blocks.push({ v: (a.v * a.w + b.v * b.w) / ww, w: ww, n: a.n + b.n });
    }
  }
  const out: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.v);
  return out;
}

function gapAfter(group: string[], t: number, cons: LayoutConstraint[]): number {
  let gap = GROUP_GAP;
  for (const c of cons) if (c.type === 'space' && t >= c.t0 && t <= c.t1 && group.includes(c.character)) gap = c.gap;
  return Math.max(INNER_GAP, gap);
}

function assignY(frame: Frame, groups: string[][][], cons: LayoutConstraint[]): Record<string, (number | null)[]> {
  const T = frame.T;
  const y: Record<string, (number | null)[]> = {};
  const base: Record<string, (number | null)[]> = {};
  for (const c of Object.keys(frame.alive)) {
    y[c] = new Array(T).fill(null);
    base[c] = new Array(T).fill(null);
  }
  // compact baseline stacking
  for (let t = 0; t < T; t++) {
    let top = 0;
    groups[t].forEach((g, k) => {
      g.forEach((c, i) => {
        base[c][t] = top + i * INNER_GAP;
        y[c][t] = base[c][t];
      });
      if (k < groups[t].length - 1) top += (g.length - 1) * INNER_GAP + gapAfter(g, t, cons);
    });
  }
  const bends = cons.filter((c): c is Extract<LayoutConstraint, { type: 'bend' }> => c.type === 'bend');
  const straights = cons.filter((c): c is Extract<LayoutConstraint, { type: 'straighten' }> => c.type === 'straighten');

  for (let it = 0; it < 120; it++) {
    const forward = it % 2 === 0;
    // straighten targets from current positions
    const straightTargets = straights.map((s) => {
      const vals: number[] = [];
      for (let t = s.t0; t <= s.t1; t++) {
        const v = y[s.character]?.[t];
        if (v != null) vals.push(v);
      }
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    });
    for (let step = 0; step < T; step++) {
      const t = forward ? step : T - 1 - step;
      const gs = groups[t];
      const desired: number[] = [];
      const weights: number[] = [];
      gs.forEach((g) => {
        let num = 0;
        let den = 0;
        g.forEach((c, i) => {
          const off = i * INNER_GAP;
          const add = (val: number, w: number) => {
            num += w * (val - off);
            den += w;
          };
          const prev = t > 0 ? y[c][t - 1] : null;
          const next = t < T - 1 ? y[c][t + 1] : null;
          if (prev != null) add(prev, 1);
          if (next != null) add(next, 1);
          add(base[c][t]!, 0.04);
          straights.forEach((s, si) => {
            const tgt = straightTargets[si];
            if (s.character === c && t >= s.t0 && t <= s.t1 && tgt != null) add(tgt, 6);
          });
          for (const b of bends) if (b.character === c && b.t === t) add(b.y, 40);
        });
        desired.push(num / den);
        weights.push(den);
      });
      const cum: number[] = [];
      let acc = 0;
      gs.forEach((g, k) => {
        cum.push(acc);
        acc += (g.length - 1) * INNER_GAP + gapAfter(g, t, cons);
      });
      const z = isotonic(desired.map((d, k) => d - cum[k]), weights);
      gs.forEach((g, k) => {
        const top = z[k] + cum[k];
        g.forEach((c, i) => (y[c][t] = top + i * INNER_GAP));
      });
    }
  }
  // round for stable output
  for (const c of Object.keys(y)) y[c] = y[c].map((v) => (v == null ? null : Math.round(v * 10) / 10));
  return y;
}

export function computeMetrics(y: Record<string, (number | null)[]>, T: number): LayoutMetrics {
  let crossings = 0;
  let wiggles = 0;
  let wiggleDistance = 0;
  let min = Infinity;
  let max = -Infinity;
  const chars = Object.keys(y);
  for (let t = 0; t < T; t++) {
    for (const c of chars) {
      const v = y[c][t];
      if (v == null) continue;
      min = Math.min(min, v);
      max = Math.max(max, v);
      const n = t + 1 < T ? y[c][t + 1] : null;
      if (n != null && Math.abs(n - v) > 0.5) {
        wiggles++;
        wiggleDistance += Math.abs(n - v);
      }
    }
    if (t + 1 >= T) continue;
    const common = chars.filter((c) => y[c][t] != null && y[c][t + 1] != null);
    for (let i = 0; i < common.length; i++)
      for (let j = i + 1; j < common.length; j++) {
        const a = y[common[i]][t]! - y[common[j]][t]!;
        const b = y[common[i]][t + 1]! - y[common[j]][t + 1]!;
        if (a * b < 0) crossings++;
      }
  }
  return {
    crossings,
    wiggles,
    wiggleDistance: Math.round(wiggleDistance),
    height: Number.isFinite(max) ? Math.round(max - min) : 0,
  };
}

let counter = 0;

/** tool execute: (story_script, constraints[, reshapes]) -> layout */
export function optimizeLayout(
  script: StoryScript,
  constraints: LayoutConstraint[],
  opts: { label?: string; reshapes?: SketchReshape[]; id?: string } = {},
): Layout {
  const frame = buildFrame(script);
  const { groups, scenes } = sweepOrder(frame, constraints);
  let y = assignY(frame, groups, constraints);
  const reshapes = opts.reshapes ?? [];
  if (reshapes.length) y = applyReshapes(y, frame.T, reshapes);
  return {
    id: opts.id ?? `layout_${Date.now().toString(36)}_${counter++}`,
    label: opts.label ?? 'Layout',
    constraints: [...constraints],
    reshapes: [...reshapes],
    T: frame.T,
    groups,
    groupScenes: scenes,
    y,
    metrics: computeMetrics(y, frame.T),
  };
}

/** Characters at time t sorted top to bottom by y. */
export function orderAt(layout: Layout, t: number): string[] {
  return Object.keys(layout.y)
    .filter((c) => layout.y[c][t] != null)
    .sort((a, b) => layout.y[a][t]! - layout.y[b][t]!);
}

export function aliveRange(layout: Layout, c: string): [number, number] | null {
  const ys = layout.y[c];
  if (!ys) return null;
  const first = ys.findIndex((v) => v != null);
  if (first < 0) return null;
  let last = first;
  ys.forEach((v, i) => {
    if (v != null) last = i;
  });
  return [first, last];
}

export function groupIndexOf(layout: Layout, c: string, t: number): number {
  return layout.groups[t].findIndex((g) => g.includes(c));
}
