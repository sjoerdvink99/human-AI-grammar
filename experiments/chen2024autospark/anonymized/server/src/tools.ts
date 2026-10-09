// Deterministic tool steps (tool_1 .. tool_4).
import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
import type { ConceptGraph, KeywordCandidate, LibraryItem, MindNode } from '../../shared/types.ts';

const STOP = new Set(['poster', 'design', 'image', 'the', 'and', 'with', 'a', 'of', 'for', 'event', 'style', 'feel', 'feeling', 'like']);

/** Groups raw per-item model output into the r3_1 keyword collection (no filtering). */
export function groupRawKeywords(raw: { itemId: string; keywords: string[] }[]): KeywordCandidate[] {
  const map = new Map<string, Set<string>>();
  for (const { itemId, keywords } of raw)
    for (const k of keywords) {
      const kw = k.trim();
      if (!kw) continue;
      if (!map.has(kw)) map.set(kw, new Set());
      map.get(kw)!.add(itemId);
    }
  return sortCandidates(map);
}

function sortCandidates(map: Map<string, Set<string>>): KeywordCandidate[] {
  return [...map.entries()]
    .map(([keyword, ids]) => ({ keyword, itemIds: [...ids], count: ids.size }))
    .sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword));
}

/** P1 tool_1 select: r3_1 → r3_2. Lower-case, dedupe, drop stop-words, overly long terms; keep the `limit` most frequent. */
export function selectKeywords(candidates: KeywordCandidate[], limit = 80): KeywordCandidate[] {
  const map = new Map<string, Set<string>>();
  for (const c of candidates) {
    const kw = c.keyword.toLowerCase().trim().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, ' ');
    if (kw.length < 3 || STOP.has(kw) || kw.split(' ').length > 3) continue;
    if (!map.has(kw)) map.set(kw, new Set());
    c.itemIds.forEach((id) => map.get(kw)!.add(id));
  }
  return sortCandidates(map).slice(0, limit);
}

/** P1 tool_1 compose: r3_4 → r4. Keyword–item links plus keyword–keyword co-occurrence. */
export function composeConceptGraph(keywords: KeywordCandidate[], items: LibraryItem[]): ConceptGraph {
  const kws = keywords.map((k) => ({ id: `kw:${k.keyword}`, label: k.keyword, itemIds: k.itemIds }));
  const links: ConceptGraph['links'] = [];
  for (const k of kws) for (const it of k.itemIds) links.push({ source: k.id, target: it, kind: 'keyword-item', weight: 1 });
  for (let i = 0; i < kws.length; i++)
    for (let j = i + 1; j < kws.length; j++) {
      const shared = kws[i].itemIds.filter((x) => kws[j].itemIds.includes(x)).length;
      if (shared > 0) links.push({ source: kws[i].id, target: kws[j].id, kind: 'keyword-keyword', weight: shared });
    }
  return { keywords: kws, items: items.map((i) => ({ id: i.id })), links };
}

/** P2 tool_1 match: r8 (relevance vector over r4 keywords) → r9 top-k concepts. */
export function matchConcepts(graph: ConceptGraph, vector: number[], k = 6, exclude: string[] = []): string[] {
  return graph.keywords
    .map((kw, i) => ({ label: kw.label, score: vector[i] ?? 0 }))
    .filter((x) => x.score > 0.15 && !exclude.includes(x.label))
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.label);
}

/** P3 tool_1 match: r11 (selected idea nodes) + r4 → r12 library images, ranked by concept overlap. */
export function matchImages(graph: ConceptGraph, items: LibraryItem[], nodes: MindNode[], k = 6, exclude: string[] = []): LibraryItem[] {
  const score = new Map<string, number>();
  for (const node of nodes) {
    const words = new Set(node.text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    const concepts = new Set((node.concepts ?? []).map((c) => c.toLowerCase()));
    for (const kw of graph.keywords) {
      const lexical = kw.label.split(' ').some((w) => words.has(w)) ? 1 : 0;
      const viaConcept = concepts.has(kw.label) ? 1 : 0;
      const w = lexical + viaConcept;
      if (!w) continue;
      for (const id of kw.itemIds) score.set(id, (score.get(id) ?? 0) + w);
    }
  }
  return items
    .filter((it) => (score.get(it.id) ?? 0) > 0 && !exclude.includes(it.id))
    .sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0))
    .slice(0, k);
}

/** P6 tool_3 translate: r26 vectors → r27 2D positions via PCA (power iteration), normalized to [0,1]. */
export function projectPCA(vectors: number[][]): { x: number; y: number }[] {
  const n = vectors.length;
  if (n === 0) return [];
  const d = vectors[0].length;
  const mean = Array(d).fill(0);
  for (const v of vectors) v.forEach((x, i) => (mean[i] += x / n));
  const X = vectors.map((v) => v.map((x, i) => x - mean[i]));
  const cov = Array.from({ length: d }, (_, i) => Array.from({ length: d }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0) / Math.max(1, n - 1)));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c));
    for (let it = 0; it < 200; it++) {
      let w = cov.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      for (const prev of comps) {
        const dot = w.reduce((s, x, j) => s + x * prev[j], 0);
        w = w.map((x, j) => x - dot * prev[j]);
      }
      const norm = Math.hypot(...w) || 1;
      v = w.map((x) => x / norm);
    }
    comps.push(v);
  }
  const pts = X.map((r) => ({ x: r.reduce((s, x, j) => s + x * comps[0][j], 0), y: r.reduce((s, x, j) => s + x * comps[1][j], 0) }));
  const norm = (vals: number[]) => {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return vals.map((v) => (hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo)));
  };
  const xs = norm(pts.map((p) => p.x));
  const ys = norm(pts.map((p) => p.y));
  return pts.map((_, i) => ({ x: xs[i], y: ys[i] }));
}

/** P7 tool_4 decompose: r29 image → r31 grid×grid PNG patches. Returns file paths and URLs. */
export async function decomposePatches(imageFile: string, outDir: string, grid = 3): Promise<{ files: string[]; urls: string[] }> {
  const size = 480;
  const buf = await sharp(imageFile, { density: 144 }).resize(size, size, { fit: 'fill' }).png().toBuffer();
  const cell = size / grid;
  const stem = `patch-${path.basename(imageFile).replace(/\W/g, '_')}-${Date.now()}`;
  fs.mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  const urls: string[] = [];
  for (let gy = 0; gy < grid; gy++)
    for (let gx = 0; gx < grid; gx++) {
      const name = `${stem}-${gy}${gx}.png`;
      const file = path.join(outDir, name);
      await sharp(buf).extract({ left: gx * cell, top: gy * cell, width: cell, height: cell }).toFile(file);
      files.push(file);
      urls.push(`/images/tmp/${name}`);
    }
  return { files, urls };
}

/**
 * P7 tool_4 evaluate: r32 → r33. Each patch vector is centred on the mean patch vector (removing what
 * all patches share), then compared to the phrase vector by cosine similarity.
 */
export function patchPhraseScores(patches: number[][], phrase: number[]): number[] {
  const d = phrase.length;
  const mean = Array.from({ length: d }, (_, i) => patches.reduce((s, p) => s + (p[i] ?? 0), 0) / Math.max(1, patches.length));
  return cosineScores(patches.map((p) => p.map((x, i) => x - mean[i])), phrase);
}

/** Cosine similarity of each vector with a reference vector. */
export function cosineScores(patches: number[][], phrase: number[]): number[] {
  const cos = (a: number[], b: number[]) => {
    const dot = a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
    const na = Math.hypot(...a);
    const nb = Math.hypot(...b);
    return na && nb ? dot / (na * nb) : 0;
  };
  return patches.map((p) => cos(p, phrase));
}

/** P7 tool_4 translate: r33 → r34 heat values normalized to [0,1] (rendered as an overlay in the UI). */
export function scoresToHeatmap(scores: number[]): number[] {
  const lo = Math.min(...scores);
  const hi = Math.max(...scores);
  return scores.map((s) => (hi - lo < 1e-6 ? 0.5 : (s - lo) / (hi - lo)));
}

/** Rasterize any stored image (SVG or bitmap) to a PNG the vision model can read. */
export async function rasterize(imageFile: string, outDir: string): Promise<string> {
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `r-${path.basename(imageFile).replace(/\W/g, '_')}.png`);
  if (!fs.existsSync(out)) await sharp(imageFile, { density: 144 }).resize(512, 512, { fit: 'inside' }).png().toFile(out);
  return out;
}
