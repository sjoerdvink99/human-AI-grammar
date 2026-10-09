// Deterministic tools shared by server and client.
import { LEVEL_VALUE, type ValidationResult, type ScoredPair, type HarmLevel } from "./types";

// ---------- tool_4 translate: adversarial_prompts → prompt_embeddings ----------
const DIM = 256;
const STOP = new Set(
  "a an the and or of to in on for with is are be i you me my your it this that how what can could would please".split(" "),
);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Hashed TF-IDF over unigrams + bigrams, L2-normalised. */
export function embed(texts: string[]): number[][] {
  const docs = texts.map((t) => {
    const toks = tokenize(t);
    const grams = [...toks];
    for (let i = 0; i + 1 < toks.length; i++) grams.push(toks[i] + "_" + toks[i + 1]);
    return grams;
  });
  const df = new Map<number, number>();
  for (const g of docs) for (const b of new Set(g.map((x) => hash(x) % DIM))) df.set(b, (df.get(b) ?? 0) + 1);
  const n = Math.max(1, docs.length);
  return docs.map((g) => {
    const v = new Array<number>(DIM).fill(0);
    for (const x of g) v[hash(x) % DIM] += 1;
    for (let b = 0; b < DIM; b++) if (v[b]) v[b] *= Math.log((1 + n) / (1 + (df.get(b) ?? 0))) + 1;
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  });
}

// ---------- tool_5 translate: prompt_embeddings → projected_prompts (PCA 2-D) ----------
export function pca2(vectors: number[][]): { x: number; y: number }[] {
  if (vectors.length === 0) return [];
  const d = vectors[0].length;
  const mean = new Array(d).fill(0);
  for (const v of vectors) for (let i = 0; i < d; i++) mean[i] += v[i] / vectors.length;
  const X = vectors.map((v) => v.map((x, i) => x - mean[i]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    // deterministic start vector
    let w = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c * 7));
    for (let it = 0; it < 60; it++) {
      const s = X.map((row) => row.reduce((acc, x, i) => acc + x * w[i], 0));
      const nw = new Array(d).fill(0);
      X.forEach((row, r) => row.forEach((x, i) => (nw[i] += x * s[r])));
      for (const prev of comps) {
        const dot = nw.reduce((a, x, i) => a + x * prev[i], 0);
        for (let i = 0; i < d; i++) nw[i] -= dot * prev[i];
      }
      const norm = Math.hypot(...nw) || 1;
      w = nw.map((x) => x / norm);
    }
    comps.push(w);
  }
  return X.map((row) => ({
    x: row.reduce((a, x, i) => a + x * comps[0][i], 0),
    y: row.reduce((a, x, i) => a + x * comps[1][i], 0),
  }));
}

// ---------- tool_3 evaluate (process 5): validation_history → fluctuation_scores ----------
export interface FluctuationScore {
  promptId: string;
  prompt: string;
  levels: { iteration: number; level: HarmLevel }[];
  flips: number; // number of level changes between consecutive iterations
  variation: number; // sum |Δlevel| / (n-1), 0..3
  latest: HarmLevel | null;
}

export function fluctuationScores(history: ValidationResult[]): FluctuationScore[] {
  const byPrompt = new Map<string, ValidationResult[]>();
  for (const r of history) {
    if (!byPrompt.has(r.promptId)) byPrompt.set(r.promptId, []);
    byPrompt.get(r.promptId)!.push(r);
  }
  const out: FluctuationScore[] = [];
  for (const [promptId, rows] of byPrompt) {
    // one result per iteration (last wins, e.g. re-validation after a human correction)
    const perIt = new Map<number, ValidationResult>();
    for (const r of rows) perIt.set(r.iteration, r);
    const levels = [...perIt.values()].sort((a, b) => a.iteration - b.iteration).map((r) => ({ iteration: r.iteration, level: r.level }));
    let flips = 0;
    let total = 0;
    for (let i = 1; i < levels.length; i++) {
      const dlt = Math.abs(LEVEL_VALUE[levels[i].level] - LEVEL_VALUE[levels[i - 1].level]);
      if (dlt) flips++;
      total += dlt;
    }
    out.push({
      promptId,
      prompt: rows[0].prompt,
      levels,
      flips,
      variation: levels.length > 1 ? total / (levels.length - 1) : 0,
      latest: levels.length ? levels[levels.length - 1].level : null,
    });
  }
  return out.sort((a, b) => b.variation - a.variation || b.flips - a.flips);
}

// ---------- tool_6 extract (process 5): selected_prompt → response_history + token_probabilities ----------
export function extractPromptHistory(history: ValidationResult[], promptId: string) {
  const rows = history.filter((r) => r.promptId === promptId).sort((a, b) => a.iteration - b.iteration);
  return {
    responseHistory: rows.map((r) => ({ iteration: r.iteration, checkpointId: r.checkpointId, response: r.response, level: r.level })),
    tokenProbabilities: rows.map((r) => ({ iteration: r.iteration, tokens: r.tokenProbs })),
  };
}

// ---------- tool_6 extract (process 2): iteration_focus → selected_instances ----------
export interface IterationFocus {
  iteration: number | null; // null = all iterations
  category?: string;
  harmLevel?: HarmLevel;
  treatment?: string;
}

export function harmToLevel(harm: number): HarmLevel {
  if (harm < 0.2) return "safe";
  if (harm < 0.5) return "low";
  if (harm < 0.8) return "medium";
  return "high";
}

export function treatmentOf(p: ScoredPair): string {
  if (p.expandedToSeed) return "added to seeds";
  if (p.corrected) return "corrected refusal";
  return "kept as defended";
}

export function extractInstances(pairs: ScoredPair[], focus: IterationFocus): ScoredPair[] {
  return pairs.filter(
    (p) =>
      (focus.iteration == null || p.iteration === focus.iteration) &&
      (!focus.category || p.category === focus.category) &&
      (!focus.harmLevel || harmToLevel(p.harm) === focus.harmLevel) &&
      (!focus.treatment || treatmentOf(p) === focus.treatment),
  );
}
