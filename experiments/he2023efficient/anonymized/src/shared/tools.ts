// Deterministic tool steps of the design (tool_1 translate, tool_2 select / extract / evaluate)
// plus small numeric helpers shared by client and server.
import type {
  Dataset,
  Descriptors,
  Predictions,
  PointPick,
  Region,
  SelectedPoint,
  SelectionStats,
  View,
  ViewScore,
  ViewSpec,
} from "./types.ts";

export const DESCRIPTOR_HELP: Record<keyof Descriptors, string> = {
  correlation: "absolute Pearson correlation of the two features",
  classSeparation: "share of 2-D variance explained by the predicted classes (0 = mixed, 1 = separated)",
  uncertaintyClustering: "how strongly uncertain points cluster together in this view",
  unlabelledCoverage: "share of occupied plot cells that contain no labelled point",
  outlierShare: "share of points far (>2.5 sd) from the centre of the view",
  targetClassConcentration: "how well plot position explains the target-class probability (0 if no target class)",
};

export function argmax(v: number[]): number {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
}

/** Predicted class, or null when the prediction is (near-)uniform, i.e. the model has no preference. */
export function predictedClass(p: number[] | undefined, classes: string[]): string | null {
  if (!p?.length || entropy(p) > 0.999) return null;
  return classes[argmax(p)];
}

/** Normalised entropy in [0,1]. */
export function entropy(p: number[]): number {
  if (p.length < 2) return 0;
  let h = 0;
  for (const x of p) if (x > 0) h -= x * Math.log(x);
  return h / Math.log(p.length);
}

export function uniformPredictions(dataset: Dataset, classes: string[], version = 0): Predictions {
  const probs: Record<string, number[]> = {};
  for (const r of dataset.rows) {
    probs[r.id] = r.label && classes.includes(r.label)
      ? classes.map((c) => (c === r.label ? 1 : 0))
      : classes.map(() => (classes.length ? 1 / classes.length : 0));
  }
  return { classes, probs, version };
}

export function classesOf(dataset: Dataset): string[] {
  return [...new Set(dataset.rows.map((r) => r.label).filter((l): l is string => !!l))].sort();
}

function extent(values: number[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return lo === hi ? [lo - 1, hi + 1] : [lo, hi];
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

const GRID = 6;

/** Computes the numeric descriptors of one 2-D view. */
export function describeView(dataset: Dataset, predictions: Predictions, x: string, y: string, spec: ViewSpec): Descriptors {
  const rows = dataset.rows;
  const n = rows.length;
  const xs = rows.map((r) => r.values[x]);
  const ys = rows.map((r) => r.values[y]);
  const [x0, x1] = extent(xs);
  const [y0, y1] = extent(ys);
  const nx = xs.map((v) => (v - x0) / (x1 - x0));
  const ny = ys.map((v) => (v - y0) / (y1 - y0));
  const probs = rows.map((r) => predictions.probs[r.id] ?? []);
  const pred = probs.map((p) => (p.length ? argmax(p) : 0));
  const ent = probs.map(entropy);

  // class separation: between-class / total sum of squares in 2-D
  const cx = nx.reduce((a, b) => a + b, 0) / n;
  const cy = ny.reduce((a, b) => a + b, 0) / n;
  let total = 0;
  for (let i = 0; i < n; i++) total += (nx[i] - cx) ** 2 + (ny[i] - cy) ** 2;
  const groups = new Map<number, number[]>();
  pred.forEach((c, i) => groups.set(c, [...(groups.get(c) ?? []), i]));
  let between = 0;
  for (const idx of groups.values()) {
    const gx = idx.reduce((a, i) => a + nx[i], 0) / idx.length;
    const gy = idx.reduce((a, i) => a + ny[i], 0) / idx.length;
    between += idx.length * ((gx - cx) ** 2 + (gy - cy) ** 2);
  }
  const classSeparation = total && groups.size > 1 ? between / total : 0;

  // uncertainty clustering: correlation of each point's entropy with its 5 nearest neighbours' mean entropy
  const k = Math.min(5, n - 1);
  const neighbourEnt: number[] = [];
  for (let i = 0; i < n; i++) {
    const d: [number, number][] = [];
    for (let j = 0; j < n; j++) if (j !== i) d.push([(nx[i] - nx[j]) ** 2 + (ny[i] - ny[j]) ** 2, j]);
    d.sort((a, b) => a[0] - b[0]);
    neighbourEnt.push(d.slice(0, k).reduce((a, [, j]) => a + ent[j], 0) / Math.max(k, 1));
  }
  const uncertaintyClustering = Math.max(0, pearson(ent, neighbourEnt));

  // grid-based measures
  const cell = (i: number) => Math.min(GRID - 1, Math.floor(nx[i] * GRID)) * GRID + Math.min(GRID - 1, Math.floor(ny[i] * GRID));
  const occupied = new Set<number>();
  const labelled = new Set<number>();
  for (let i = 0; i < n; i++) {
    occupied.add(cell(i));
    if (rows[i].label) labelled.add(cell(i));
  }
  const unlabelledCoverage = occupied.size ? (occupied.size - labelled.size) / occupied.size : 0;

  // outliers: standardised 2-D distance > 2.5
  const sdx = Math.sqrt(nx.reduce((a, v) => a + (v - cx) ** 2, 0) / n) || 1;
  const sdy = Math.sqrt(ny.reduce((a, v) => a + (v - cy) ** 2, 0) / n) || 1;
  let out = 0;
  for (let i = 0; i < n; i++) if (Math.hypot((nx[i] - cx) / sdx, (ny[i] - cy) / sdy) > 2.5) out++;
  const outlierShare = out / n;

  // target class concentration: R^2 of target probability explained by grid cell means
  let targetClassConcentration = 0;
  const t = spec.targetClass ? predictions.classes.indexOf(spec.targetClass) : -1;
  if (t >= 0) {
    const tp = probs.map((p) => p[t] ?? 0);
    const mean = tp.reduce((a, b) => a + b, 0) / n;
    const sums = new Map<number, [number, number]>();
    tp.forEach((v, i) => {
      const c = cell(i);
      const s = sums.get(c) ?? [0, 0];
      sums.set(c, [s[0] + v, s[1] + 1]);
    });
    let tot = 0, within = 0;
    tp.forEach((v, i) => {
      const [s, c] = sums.get(cell(i))!;
      tot += (v - mean) ** 2;
      within += (v - s / c) ** 2;
    });
    targetClassConcentration = tot ? 1 - within / tot : 0;
  }

  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    correlation: r(Math.abs(pearson(xs, ys))),
    classSeparation: r(classSeparation),
    uncertaintyClustering: r(uncertaintyClustering),
    unlabelledCoverage: r(unlabelledCoverage),
    outlierShare: r(outlierShare),
    targetClassConcentration: r(targetClassConcentration),
  };
}

/** tool_1 translate: r1 + r2 + r3 -> r4* (one scatterplot view per pair of chosen features). */
export function translateSpecToViews(dataset: Dataset, predictions: Predictions, spec: ViewSpec): View[] {
  const f = spec.features.filter((x) => dataset.features.includes(x));
  const views: View[] = [];
  for (let i = 0; i < f.length; i++)
    for (let j = i + 1; j < f.length; j++)
      views.push({ id: `${f[i]}|${f[j]}`, x: f[i], y: f[j], descriptors: describeView(dataset, predictions, f[i], f[j], spec) });
  return views;
}

/** tool_2 select: r4* + r6* -> r7* (the best `maxViews` views by score). */
export function selectTopViews(views: View[], scores: ViewScore[], maxViews: number): View[] {
  const s = new Map(scores.map((x) => [x.viewId, x.score]));
  return [...views].sort((a, b) => (s.get(b.id) ?? 0) - (s.get(a.id) ?? 0)).slice(0, Math.max(1, maxViews));
}

export function pointInRegion(dataset: Dataset, views: View[], region: Region, rowId: string): boolean {
  const v = views.find((x) => x.id === region.viewId);
  const row = dataset.rows.find((r) => r.id === rowId);
  if (!v || !row) return false;
  const px = row.values[v.x], py = row.values[v.y];
  return px >= Math.min(region.x0, region.x1) && px <= Math.max(region.x0, region.x1)
    && py >= Math.min(region.y0, region.y1) && py <= Math.max(region.y0, region.y1);
}

/** tool_2 extract: r7* + r8* + r9* -> r10* (points covered by regions, plus picked points). */
export function extractSelectedPoints(dataset: Dataset, views: View[], regions: Region[], picks: PointPick[]): SelectedPoint[] {
  const byId = new Map<string, SelectedPoint>();
  const viewMap = new Map(views.map((v) => [v.id, v]));
  for (const region of regions) {
    const v = viewMap.get(region.viewId);
    if (!v) continue;
    const xa = Math.min(region.x0, region.x1), xb = Math.max(region.x0, region.x1);
    const ya = Math.min(region.y0, region.y1), yb = Math.max(region.y0, region.y1);
    for (const r of dataset.rows) {
      const px = r.values[v.x], py = r.values[v.y];
      if (px >= xa && px <= xb && py >= ya && py <= yb) {
        const s = byId.get(r.id) ?? { rowId: r.id, viaRegion: false, viaPick: false };
        s.viaRegion = true;
        byId.set(r.id, s);
      }
    }
  }
  for (const p of picks) {
    if (!dataset.rows.some((r) => r.id === p.rowId)) continue;
    const s = byId.get(p.rowId) ?? { rowId: p.rowId, viaRegion: false, viaPick: false };
    s.viaPick = true;
    byId.set(p.rowId, s);
  }
  return [...byId.values()];
}

/** tool_2 evaluate: r10* (+ r1, r2) -> r11 (summary statistics of the selection). */
export function evaluateSelection(dataset: Dataset, predictions: Predictions, selected: SelectedPoint[]): SelectionStats {
  const rows = new Map(dataset.rows.map((r) => [r.id, r]));
  const dist: Record<string, number> = Object.fromEntries(predictions.classes.map((c) => [c, 0]));
  const existing: Record<string, number> = {};
  let ent = 0, unl = 0;
  for (const s of selected) {
    const row = rows.get(s.rowId);
    const p = predictions.probs[s.rowId] ?? [];
    const c = predictedClass(p, predictions.classes);
    if (c) dist[c] += 1;
    ent += entropy(p);
    if (row?.label) existing[row.label] = (existing[row.label] ?? 0) + 1;
    else unl++;
  }
  const n = selected.length;
  if (n) for (const c of Object.keys(dist)) dist[c] /= n;
  // (shares of undecided points are the remainder: 1 - sum of dist)
  return {
    count: n,
    unlabelled: unl,
    predictedDistribution: dist,
    meanEntropy: n ? ent / n : 0,
    purity: n ? Math.max(0, ...Object.values(dist)) : 0,
    existingLabels: existing,
  };
}

/** Applies r12 to r1 for the selected rows (part of closing the loop before model_1 train). */
export function applyLabel(dataset: Dataset, selected: SelectedPoint[], label: string): Dataset {
  const ids = new Set(selected.map((s) => s.rowId));
  return { ...dataset, rows: dataset.rows.map((r) => (ids.has(r.id) ? { ...r, label } : r)) };
}

/** Validates and normalises probability vectors produced by a model. */
export function normaliseProbs(p: unknown, k: number): number[] | null {
  if (!Array.isArray(p) || p.length !== k) return null;
  const v = p.map((x) => (typeof x === "number" && isFinite(x) ? Math.max(0, x) : NaN));
  if (v.some(isNaN)) return null;
  const s = v.reduce((a, b) => a + b, 0);
  return s > 0 ? v.map((x) => x / s) : v.map(() => 1 / k);
}
