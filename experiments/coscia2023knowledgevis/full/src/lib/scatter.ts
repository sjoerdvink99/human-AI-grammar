import type { PredictionRow, Prompt } from '../../shared/types';

export interface Point { x: number; y: number }
export type PromptPositions = Record<string, Point>;

export interface WordPoint extends Point {
  word: string;
  total: number; // summed probability over visible prompts
  max: number;
  promptIds: string[];
}

/** Default anchor layout: prompts evenly spaced on an ellipse. */
export function defaultPositions(prompts: Prompt[], width: number, height: number): PromptPositions {
  const out: PromptPositions = {};
  const cx = width / 2, cy = height / 2, rx = width / 2 - 70, ry = height / 2 - 40;
  prompts.forEach((p, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, prompts.length);
    out[p.id] = prompts.length === 1 ? { x: cx, y: cy } : { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
  return out;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/**
 * [tool_1 modify] for the scatter plot: each predicted word is placed at the probability-weighted
 * mean of the anchor positions of the prompts that predicted it, with a small deterministic offset
 * so that words tied to the same anchors do not overlap exactly.
 */
export function layoutScatter(predictions: PredictionRow[], positions: PromptPositions): WordPoint[] {
  const acc = new Map<string, { sx: number; sy: number; w: number; max: number; ids: string[] }>();
  for (const r of predictions) {
    const a = positions[r.promptId];
    if (!a) continue;
    const e = acc.get(r.word) ?? { sx: 0, sy: 0, w: 0, max: 0, ids: [] };
    e.sx += a.x * r.probability;
    e.sy += a.y * r.probability;
    e.w += r.probability;
    e.max = Math.max(e.max, r.probability);
    e.ids.push(r.promptId);
    acc.set(r.word, e);
  }
  return [...acc].map(([word, e]) => {
    const ang = hash(word) * 2 * Math.PI;
    const rad = 10 + hash(word + '#') * 28;
    return {
      word,
      x: e.sx / e.w + Math.cos(ang) * rad,
      y: e.sy / e.w + Math.sin(ang) * rad,
      total: e.w,
      max: e.max,
      promptIds: e.ids,
    };
  });
}

/** Convex hull (monotone chain) of anchor points, used to draw the plot's surrounding geometry. */
export function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
