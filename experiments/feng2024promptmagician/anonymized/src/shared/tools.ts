// Deterministic tool steps of the design. Each function is named after the operation and
// the representations it produces (see PLAN.md / README.md for the mapping).
import type {
  ClusterLabel,
  ClusterNode,
  GeneratedImage,
  GenerationConfig,
  GenerationRequest,
  ImageDetail,
  ImageRecord,
  KeywordScore,
  LabelledNode,
  LayoutPoint,
  PromptRow,
  SelectionSummary,
  Vector,
} from "./types";

/** The shared concept space of model_2 (text and images are rated on the same axes, 0–9). */
export const AXES = [
  "warm colours", "cool colours", "dark", "bright", "pastel", "monochrome", "high contrast", "colourful",
  "realistic", "abstract", "minimal", "highly detailed", "cartoonish", "geometric", "organic shapes", "textured",
  "nature", "landscape", "architecture / city", "people", "animals", "plants / flowers", "technology / machines", "space / sky",
  "water / sea", "food", "interior", "fantasy", "futuristic", "vintage / retro",
  "calm", "energetic", "gloomy", "whimsical", "dramatic", "night",
  "centred subject", "symmetric", "crowded", "lots of empty space",
] as const;

const STOP = new Set(
  "a an the of in on at with and or for to by from is are be as it its this that into over under very".split(" "),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Prompt phrases: comma-separated pieces, normalised. */
export function phrases(prompt: string): string[] {
  return prompt
    .split(/[,;]/)
    .map((p) => p.trim().toLowerCase().replace(/\s+/g, " "))
    .filter((p) => p.length > 0);
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- process 1

/** [tool select]: r1 + r2 + r3 → r4*. Retrieves rows similar to the prompt and builds generation requests. */
export function selectRequests(prompt: string, config: GenerationConfig, rows: PromptRow[]): GenerationRequest[] {
  const n = Math.max(1, Math.min(48, Math.round(config.imageCount)));
  const q = new Set(tokenize(prompt));
  const promptPhrases = new Set(phrases(prompt));
  const df = new Map<string, number>();
  for (const r of rows) for (const t of new Set(tokenize(r.prompt))) df.set(t, (df.get(t) ?? 0) + 1);
  const idf = (t: string) => Math.log(1 + rows.length / (df.get(t) ?? 1));
  const rand = mulberry32(config.seed);
  const scored = rows
    .map((r) => {
      const toks = new Set(tokenize(r.prompt));
      let s = 0;
      for (const t of q) if (toks.has(t)) s += idf(t);
      const norm = Math.sqrt(toks.size || 1);
      return { r, score: s / norm, tie: rand() };
    })
    .sort((a, b) => b.score - a.score || a.tie - b.tie);
  if (scored.length === 0) {
    return Array.from({ length: n }, (_, i) => ({
      id: `req${i + 1}`, prompt, modifiers: [], sourceRowId: "", sourcePrompt: "", similarity: 0,
      detail: 3, palette: "any", style: config.style, seed: config.seed + i,
    }));
  }
  const maxScore = scored[0].score || 1;
  const out: GenerationRequest[] = [];
  for (let i = 0; i < n; i++) {
    const { r, score } = scored[i % scored.length];
    const pass = Math.floor(i / scored.length);
    const mods = phrases(r.prompt)
      .slice(1)
      .filter((m) => !promptPhrases.has(m));
    // later passes over the same row rotate the modifiers so variants differ
    const rotated = mods.slice(pass % Math.max(1, mods.length)).concat(mods.slice(0, pass % Math.max(1, mods.length)));
    const chosen = rotated.slice(0, Math.max(0, config.modifiersPerVariant));
    out.push({
      id: `req${i + 1}`,
      prompt: [prompt.trim(), ...chosen].filter(Boolean).join(", "),
      modifiers: chosen,
      sourceRowId: r.id,
      sourcePrompt: r.prompt,
      similarity: +(score / maxScore).toFixed(3),
      detail: r.detail,
      palette: r.palette,
      style: config.style,
      seed: config.seed * 1000 + i,
    });
  }
  return out;
}

/** How strongly `item` expresses the concepts present in `query` (asymmetric, 0–1). */
export function affinity(query: Vector, item: Vector): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < query.length; i++) {
    num += query[i] * (item[i] ?? 0);
    den += query[i] * 9;
  }
  return den === 0 ? 0 : num / den;
}

/** [tool match]: r6 + r7* (+ r4*, r5*) → r8*. */
export function matchRelevance(
  promptVector: Vector,
  imageVectors: Record<string, Vector>,
  requests: GenerationRequest[],
  images: GeneratedImage[],
): ImageRecord[] {
  const byId = new Map(requests.map((r) => [r.id, r]));
  return images
    .filter((im) => imageVectors[im.id] && byId.has(im.requestId))
    .map((im) => ({
      imageId: im.id,
      request: byId.get(im.requestId)!,
      relevance: +affinity(promptVector, imageVectors[im.id]).toFixed(3),
    }));
}

function centreNormalise(v: Vector): Vector {
  const c = v.map((x) => x - 4.5);
  const n = Math.hypot(...c) || 1;
  return c.map((x) => x / n);
}

/** [tool compose]: r9* + r10* → r11*. Image vector weighted 0.6, prompt vector 0.4. */
export function combineVectors(
  imageEmb: Record<string, Vector>,
  promptEmb: Record<string, Vector>,
): Record<string, Vector> {
  const out: Record<string, Vector> = {};
  for (const id of Object.keys(imageEmb)) {
    const a = centreNormalise(imageEmb[id]).map((x) => x * 0.6);
    const b = centreNormalise(promptEmb[id] ?? imageEmb[id]).map((x) => x * 0.4);
    out[id] = [...a, ...b];
  }
  return out;
}

/** [tool translate]: r11* → r12. PCA to two dimensions, normalised into [0.05, 0.95]. */
export function projectPCA(vectors: Record<string, Vector>): LayoutPoint[] {
  const ids = Object.keys(vectors);
  if (ids.length === 0) return [];
  if (ids.length === 1) return [{ imageId: ids[0], x: 0.5, y: 0.5 }];
  const d = vectors[ids[0]].length;
  const mean = new Array(d).fill(0);
  for (const id of ids) vectors[id].forEach((x, i) => (mean[i] += x / ids.length));
  const X = ids.map((id) => vectors[id].map((x, i) => x - mean[i]));
  const comps: Vector[] = [];
  for (let k = 0; k < 2; k++) {
    const rand = mulberry32(17 + k);
    let v = new Array(d).fill(0).map(() => rand() - 0.5);
    for (let it = 0; it < 200; it++) {
      const w = new Array(d).fill(0);
      for (const row of X) {
        const p = row.reduce((s, x, i) => s + x * v[i], 0);
        row.forEach((x, i) => (w[i] += p * x));
      }
      for (const c of comps) {
        const p = w.reduce((s, x, i) => s + x * c[i], 0);
        c.forEach((x, i) => (w[i] -= p * x));
      }
      const n = Math.hypot(...w) || 1;
      v = w.map((x) => x / n);
    }
    // fix sign deterministically
    const sgn = v.reduce((s, x) => s + x, 0) < 0 ? -1 : 1;
    comps.push(v.map((x) => x * sgn));
  }
  const pts = X.map((row) => comps.map((c) => row.reduce((s, x, i) => s + x * c[i], 0)));
  const norm = (j: number) => {
    const vals = pts.map((p) => p[j]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return (x: number) => (hi - lo < 1e-9 ? 0.5 : 0.05 + (0.9 * (x - lo)) / (hi - lo));
  };
  const nx = norm(0);
  const ny = norm(1);
  // jitter exact duplicates so thumbnails do not hide each other
  const rand = mulberry32(99);
  return ids.map((id, i) => ({ imageId: id, x: nx(pts[i][0]) + (rand() - 0.5) * 0.02, y: ny(pts[i][1]) + (rand() - 0.5) * 0.02 }));
}

function dist(a: Vector, b: Vector) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

/** [tool assign]: r12 + r11* → r13. Average-linkage agglomerative clustering. */
export function clusterHierarchy(vectors: Record<string, Vector>): ClusterNode {
  const ids = Object.keys(vectors);
  let nodes: ClusterNode[] = ids.map((id) => ({ id: `leaf:${id}`, imageIds: [id], height: 0, children: [] }));
  if (nodes.length === 0) return { id: "root", imageIds: [], height: 0, children: [] };
  let next = 1;
  const avg = (a: ClusterNode, b: ClusterNode) => {
    let s = 0;
    for (const x of a.imageIds) for (const y of b.imageIds) s += dist(vectors[x], vectors[y]);
    return s / (a.imageIds.length * b.imageIds.length);
  };
  while (nodes.length > 1) {
    let best = [0, 1];
    let bd = Infinity;
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const d = avg(nodes[i], nodes[j]);
        if (d < bd) {
          bd = d;
          best = [i, j];
        }
      }
    const [i, j] = best;
    const merged: ClusterNode = {
      id: `c${next++}`,
      imageIds: [...nodes[i].imageIds, ...nodes[j].imageIds],
      height: bd,
      children: [nodes[i], nodes[j]],
    };
    nodes = nodes.filter((_, k) => k !== i && k !== j).concat(merged);
  }
  nodes[0].id = "root";
  return nodes[0];
}

/** Cut the tree into (at most) k clusters by repeatedly splitting the highest node. */
export function cutTree<T extends ClusterNode>(tree: T, k: number): T[] {
  let clusters: T[] = [tree];
  while (clusters.length < k) {
    const splittable = clusters.filter((c) => c.children.length > 0).sort((a, b) => b.height - a.height);
    if (splittable.length === 0) break;
    const s = splittable[0];
    clusters = clusters.filter((c) => c !== s).concat(s.children as T[]);
  }
  return clusters;
}

export function allNodes<T extends ClusterNode>(tree: T): T[] {
  return [tree, ...tree.children.flatMap((c) => allNodes(c as T))];
}

/** [tool extract]: r8* + r13 → r14* (keywords) + r15* (TF-IDF score of each keyword for each cluster). */
export function extractKeywords(records: ImageRecord[], tree: ClusterNode): { keywords: string[]; scores: KeywordScore[] } {
  const phr = new Map(records.map((r) => [r.imageId, new Set(phrases(r.request.prompt))]));
  const N = records.length || 1;
  const df = new Map<string, number>();
  for (const set of phr.values()) for (const p of set) df.set(p, (df.get(p) ?? 0) + 1);
  const keywords = [...df.keys()].filter((k) => (df.get(k) ?? 0) < N || N === 1).sort();
  const scores: KeywordScore[] = [];
  for (const node of allNodes(tree)) {
    const m = node.imageIds.length;
    for (const k of keywords) {
      let c = 0;
      for (const id of node.imageIds) if (phr.get(id)?.has(k)) c++;
      if (c === 0) continue;
      const score = (c / m) * Math.log(1 + N / (df.get(k) ?? 1));
      scores.push({ nodeId: node.id, keyword: k, score: +score.toFixed(4) });
    }
  }
  return { keywords, scores };
}

/** [tool match]: r14* + r15* + r13 → r16* (cluster labels) + r17 (labelled tree). */
export function labelClusters(tree: ClusterNode, scores: KeywordScore[]): { labels: ClusterLabel[]; labelledTree: LabelledNode } {
  const byNode = new Map<string, KeywordScore[]>();
  for (const s of scores) byNode.set(s.nodeId, [...(byNode.get(s.nodeId) ?? []), s]);
  const labels: ClusterLabel[] = [];
  const walk = (n: ClusterNode): LabelledNode => {
    const top = (byNode.get(n.id) ?? []).sort((a, b) => b.score - a.score || a.keyword.localeCompare(b.keyword)).slice(0, 3);
    const kw = top.map((t) => t.keyword);
    const label = kw.slice(0, 2).join(" · ") || "(shared prompt only)";
    labels.push({ nodeId: n.id, label, keywords: kw });
    return { ...n, label, children: n.children.map(walk) };
  };
  const labelledTree = walk(tree);
  return { labels, labelledTree };
}

// ---------------------------------------------------------------- process 1 (selection) / 3 / 7

/** [tool compose]: r19* → r20 + r21* + r22 + r23 (data for the selection views). */
export function summarizeSelection(selection: string[], records: ImageRecord[], style = "", basePrompt = ""): SelectionSummary {
  const base = new Set(phrases(basePrompt));
  const sel = records.filter((r) => selection.includes(r.imageId));
  const overallCount = new Map<string, number>();
  for (const r of records) for (const p of new Set(phrases(r.request.prompt))) overallCount.set(p, (overallCount.get(p) ?? 0) + 1);
  const selCount = new Map<string, number>();
  const matrix: SelectionSummary["matrix"] = [];
  for (const r of sel)
    for (const p of new Set(phrases(r.request.prompt))) {
      selCount.set(p, (selCount.get(p) ?? 0) + 1);
      matrix.push({ keyword: p, imageId: r.imageId });
    }
  const keywords = [...selCount.entries()]
    .filter(([keyword]) => !base.has(keyword))
    .map(([keyword, c]) => {
      const inSelection = c / (sel.length || 1);
      const overall = (overallCount.get(keyword) ?? 0) / (records.length || 1);
      return { keyword, count: c, inSelection, overall, lift: overall ? inSelection / overall : 0 };
    })
    .sort((a, b) => b.count - a.count || b.lift - a.lift || a.keyword.localeCompare(b.keyword));
  const table = sel.map((r) => ({
    imageId: r.imageId,
    prompt: r.request.prompt,
    detail: r.request.detail,
    palette: r.request.palette,
    style: r.request.style || style,
    relevance: r.relevance,
  }));
  return { imageIds: sel.map((r) => r.imageId), keywords, table, matrix };
}

/** [tool match] (process 7): r38* → r39*: the matrix cells (image columns) containing the picked keywords. */
export function matchKeywordCells(keywords: string[], summary: SelectionSummary): { keyword: string; imageId: string }[] {
  const set = new Set(keywords);
  return summary.matrix.filter((c) => set.has(c.keyword));
}

// ---------------------------------------------------------------- process 2

/** [tool compose]: r25* → r26*. Templated queries for the embedding model. */
export function composeCriteria(criteria: string[]): string[] {
  return criteria
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => `an image that is ${c.replace(/^(an? |the )?image (that is |of |with )?/i, "")}`);
}

/** [tool evaluate]: r27* + r9* → r28*. Mean affinity of each image with all criteria (0–1). */
export function evaluateCriteria(criteriaVectors: Vector[], imageEmb: Record<string, Vector>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(imageEmb)) {
    const s = criteriaVectors.map((c) => affinity(c, v));
    out[id] = s.length ? +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(4) : 0;
  }
  return out;
}

/** [tool translate]: r28* → r29 data. */
export function histogram(scores: number[], bins = 20, lo = 0, hi = 1): { x0: number; x1: number; count: number }[] {
  const w = (hi - lo) / bins || 1 / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ x0: lo + i * w, x1: lo + (i + 1) * w, count: 0 }));
  for (const s of scores) out[Math.min(bins - 1, Math.max(0, Math.floor((s - lo) / w)))].count++;
  return out;
}

/** Score domain for the histogram: the observed range, padded and rounded to 0.05. */
export function scoreDomain(scores: number[]): [number, number] {
  if (scores.length === 0) return [0, 1];
  const lo = Math.max(0, Math.floor((Math.min(...scores) - 0.025) * 20) / 20);
  const hi = Math.min(1, Math.ceil((Math.max(...scores) + 0.025) * 20) / 20);
  return hi > lo ? [lo, hi] : [0, 1];
}

/** [tool select]: r28* + r30 → r31*. */
export function selectByRange(scores: Record<string, number>, range: [number, number]): string[] {
  const [lo, hi] = range[0] <= range[1] ? range : [range[1], range[0]];
  return Object.entries(scores)
    .filter(([, s]) => s >= lo && s <= hi)
    .map(([id]) => id);
}

// ---------------------------------------------------------------- process 5 / 6

/** [tool match]: r33 → r34*: images whose prompt contains the keyword. */
export function matchKeyword(keyword: string, records: ImageRecord[]): string[] {
  const k = keyword.toLowerCase().trim();
  return records.filter((r) => phrases(r.request.prompt).includes(k) || r.request.prompt.toLowerCase().includes(k)).map((r) => r.imageId);
}

/** [tool extract]: r35 → r36. */
export function extractImageDetail(
  imageId: string,
  images: GeneratedImage[],
  records: ImageRecord[],
  labelledTree: LabelledNode,
  imageEmb: Record<string, Vector>,
): ImageDetail | null {
  const im = images.find((i) => i.id === imageId);
  const rec = records.find((r) => r.imageId === imageId);
  if (!im || !rec) return null;
  // the smallest non-leaf cluster containing the image
  let label = labelledTree.label;
  let node: LabelledNode | undefined = labelledTree;
  while (node) {
    const child: LabelledNode | undefined = node.children.find((c) => c.imageIds.includes(imageId) && c.children.length > 0);
    if (!child) break;
    label = child.label;
    node = child;
  }
  const v = imageEmb[imageId] ?? [];
  const topAxes = AXES.map((axis, i) => ({ axis, value: v[i] ?? 0 }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  return { imageId, svg: im.svg, request: rec.request, relevance: rec.relevance, clusterLabel: label, topAxes };
}

// ---------------------------------------------------------------- validation of generative output

/** Validates and sanitises SVG produced by model_1. Returns null when unusable. */
export function sanitizeSvg(raw: string): string | null {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) return null;
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(href\s*=\s*["'])\s*(javascript|https?):[^"']*/gi, "$1#");
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/i.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 256 256"');
  const shapes = (svg.match(/<(rect|circle|ellipse|path|polygon|polyline|line|g)\b/gi) ?? []).length;
  if (shapes < 2) return null;
  return svg;
}

/** Validates a vector from model_2: right length, clamped to 0–9. */
export function validateVector(v: unknown, length = AXES.length): Vector | null {
  if (!Array.isArray(v) || v.length !== length) return null;
  const out = v.map((x) => (typeof x === "number" && isFinite(x) ? Math.max(0, Math.min(9, x)) : NaN));
  return out.some((x) => Number.isNaN(x)) ? null : out;
}
