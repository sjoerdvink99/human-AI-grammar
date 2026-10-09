// [tool_1 translate] (processes 1 and 4) and [tool_1 modify] (processes 2, 3, 5):
// turn predictions + cluster assignments into the data behind heat_map, set_view and scatter_plot.
import type { AnalysisSettings, ClusterAssignment, PredictionRow, PromptPositions, SortMode } from "../types";
import { promptVectors, similarityMatrix } from "./cluster";

export interface PromptInfo {
  id: string;
  text: string;
  template: string;
  value: string;
  cluster: number;
}

/** Prompts present in the rows, ordered by cluster then by original order. */
export function orderedPrompts(rows: PredictionRow[], clusters: ClusterAssignment[], allIds: string[]): PromptInfo[] {
  const clusterOf = new Map(clusters.map((c) => [c.promptId, c.cluster]));
  const first = new Map<string, PredictionRow>();
  for (const r of rows) if (!first.has(r.promptId)) first.set(r.promptId, r);
  return allIds
    .filter((id) => first.has(id))
    .map((id) => {
      const r = first.get(id)!;
      return { id, text: r.prompt, template: r.template, value: r.value, cluster: clusterOf.get(id) ?? 0 };
    })
    .sort((a, b) => a.cluster - b.cluster || allIds.indexOf(a.id) - allIds.indexOf(b.id));
}

// ---------- heat map ----------
export interface HeatMapData {
  prompts: PromptInfo[];
  matrix: number[][];
}

export function buildHeatMap(rows: PredictionRow[], prompts: PromptInfo[], kind: AnalysisSettings["similarity"]): HeatMapData {
  const ids = prompts.map((p) => p.id);
  return { prompts, matrix: similarityMatrix(ids, promptVectors(rows, ids), kind) };
}

// ---------- set view ----------
export interface WordRow {
  word: string;
  count: number; // number of prompts predicting it
  total: number; // summed probability
  max: number;
  byPrompt: Map<string, { probability: number; rank: number }>;
  dominantCluster: number;
}

export interface SetViewData {
  prompts: PromptInfo[];
  words: WordRow[];
}

export function buildSetView(rows: PredictionRow[], prompts: PromptInfo[], sortMode: SortMode): SetViewData {
  const clusterOf = new Map(prompts.map((p) => [p.id, p.cluster]));
  const map = new Map<string, WordRow>();
  for (const r of rows) {
    let w = map.get(r.word);
    if (!w) map.set(r.word, (w = { word: r.word, count: 0, total: 0, max: 0, byPrompt: new Map(), dominantCluster: 0 }));
    w.count++;
    w.total += r.probability;
    w.max = Math.max(w.max, r.probability);
    w.byPrompt.set(r.promptId, { probability: r.probability, rank: r.rank });
  }
  for (const w of map.values()) {
    const score = new Map<number, number>();
    for (const [pid, { probability }] of w.byPrompt) {
      const c = clusterOf.get(pid) ?? 0;
      score.set(c, (score.get(c) ?? 0) + probability);
    }
    w.dominantCluster = [...score.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
  }
  return { prompts, words: sortWords([...map.values()], sortMode) };
}

export function sortWords(words: WordRow[], mode: SortMode): WordRow[] {
  const by: Record<SortMode, (a: WordRow, b: WordRow) => number> = {
    frequency: (a, b) => b.count - a.count || b.total - a.total,
    probability: (a, b) => b.total - a.total || b.count - a.count,
    alphabetical: (a, b) => a.word.localeCompare(b.word),
    cluster: (a, b) => a.dominantCluster - b.dominantCluster || b.count - a.count || b.total - a.total,
  };
  return [...words].sort((a, b) => by[mode](a, b) || a.word.localeCompare(b.word));
}

// ---------- scatter plot ----------
export interface ScatterPoint {
  word: string;
  x: number;
  y: number;
  total: number;
  count: number;
  dominantCluster: number;
}

/** Default anchor layout: prompts on a circle, grouped by cluster, in the unit square [0,1]². */
export function defaultPositions(prompts: PromptInfo[]): PromptPositions {
  const n = prompts.length;
  const pos: PromptPositions = {};
  prompts.forEach((p, i) => {
    const a = (2 * Math.PI * i) / Math.max(n, 1) - Math.PI / 2;
    pos[p.id] = n === 1 ? { x: 0.5, y: 0.5 } : { x: 0.5 + 0.4 * Math.cos(a), y: 0.5 + 0.4 * Math.sin(a) };
  });
  return pos;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/** Words placed at the probability-weighted mean of the prompts that predict them. */
export function buildScatter(words: WordRow[], prompts: PromptInfo[], positions: PromptPositions): ScatterPoint[] {
  const visible = new Set(prompts.map((p) => p.id));
  const fallback = defaultPositions(prompts);
  const out: ScatterPoint[] = [];
  for (const w of words) {
    let sx = 0,
      sy = 0,
      sw = 0;
    for (const [pid, { probability }] of w.byPrompt) {
      if (!visible.has(pid)) continue;
      const p = positions[pid] ?? fallback[pid];
      const weight = Math.max(probability, 1e-3);
      sx += p.x * weight;
      sy += p.y * weight;
      sw += weight;
    }
    if (sw === 0) continue;
    // Deterministic jitter so words sharing a position stay legible; smaller for widely shared words.
    const angle = hash(w.word) * 2 * Math.PI;
    const r = (0.025 + 0.05 * hash(w.word + "#")) / Math.sqrt(w.count);
    out.push({
      word: w.word,
      x: sx / sw + r * Math.cos(angle),
      y: sy / sw + r * Math.sin(angle),
      total: w.total,
      count: w.count,
      dominantCluster: w.dominantCluster,
    });
  }
  return out;
}

export const CLUSTER_COLORS = ["#2a6fdb", "#e07a1f", "#2f9e5a", "#c23b7a", "#7a5cc7", "#8a6d3b", "#1b9aaa", "#d1495b", "#6c757d", "#a0a62b"];
export const clusterColor = (c: number) => CLUSTER_COLORS[c % CLUSTER_COLORS.length];
