// Deterministic tool operations.
// tool_1: Kansei data tool (select / compose network / match) · tool_2: thinking-map composer
// tool_3: comparison layout · tool_4: occlusion relevance analysis
import type { ComparisonMode, DesignFeature, Feedback, KanseiWord, LayoutPoint, MapNode, SemanticNetwork, ThinkingMap } from '../shared/types.ts';
import { AXES, cosine } from './axes.ts';

// ---------- tool_1 ----------
/** P1 aggregate per-review words into kansei_words_1 */
export function tool1Aggregate(perReview: Record<string, string[]>): KanseiWord[] {
  const m = new Map<string, KanseiWord>();
  for (const [fid, words] of Object.entries(perReview)) for (const w of words) {
    const k = m.get(w) ?? { word: w, count: 0, feedbackIds: [] };
    if (!k.feedbackIds.includes(fid)) { k.feedbackIds.push(fid); k.count++; }
    m.set(w, k);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

/** P1 tool_1 select: keep frequent words (min count, at most topN). */
export function tool1SelectFrequent(words: KanseiWord[], minCount = 1, topN = 60): KanseiWord[] {
  return words.filter((w) => w.count >= minCount).slice(0, topN);
}

/** P1 tool_1 compose: semantic network of kept Kansei words and car images. */
export function tool1ComposeNetwork(words: KanseiWord[], feedback: Feedback[], carIds: string[]): SemanticNetwork {
  const fb = new Map(feedback.map((f) => [f.id, f]));
  const wordEdges = new Map<string, number>();
  const carEdges = new Map<string, number>();
  const byReview = new Map<string, string[]>();
  for (const w of words) for (const fid of w.feedbackIds) {
    byReview.set(fid, [...(byReview.get(fid) ?? []), w.word]);
    const car = fb.get(fid)?.carId;
    if (car) carEdges.set(`${w.word}|${car}`, (carEdges.get(`${w.word}|${car}`) ?? 0) + 1);
  }
  for (const ws of byReview.values()) for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
    const [a, b] = [ws[i], ws[j]].sort();
    wordEdges.set(`${a}|${b}`, (wordEdges.get(`${a}|${b}`) ?? 0) + 1);
  }
  return {
    words: words.map((w) => ({ word: w.word, count: w.count })),
    cars: carIds,
    wordEdges: [...wordEdges].map(([k, weight]) => { const [a, b] = k.split('|'); return { a, b, weight }; }),
    carEdges: [...carEdges].map(([k, weight]) => { const [word, carId] = k.split('|'); return { word, carId, weight }; }),
  };
}

/** P2 tool_1 match: network words closest to the focus embedding. */
export function tool1MatchWords(focusVec: number[], netVecs: Record<string, number[]>, exclude: Set<string>, k = 8): string[] {
  return Object.entries(netVecs)
    .filter(([w]) => !exclude.has(w))
    .map(([w, v]) => [w, cosine(focusVec, v)] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([w]) => w);
}

/** P3 tool_1 match: rank dataset car images for a Kansei path through the semantic network.
 * Each path word spreads to network words by embedding similarity (exact match = 1), which spread to cars by word–car weight. */
export function tool1MatchImages(path: string[], net: SemanticNetwork, vecs: Record<string, number[]>, k = 6): { imageId: string; score: number }[] {
  const scores = new Map<string, number>(net.cars.map((c) => [c, 0]));
  path.forEach((pw, depth) => {
    const weightForDepth = 1 + depth * 0.5; // deeper (more specific) words weigh more
    for (const nw of net.words) {
      const sim = pw === nw.word ? 1 : vecs[pw] && vecs[nw.word] ? Math.max(0, cosine(vecs[pw], vecs[nw.word])) ** 3 : 0;
      if (sim < 0.05) continue;
      for (const e of net.carEdges) if (e.word === nw.word) scores.set(e.carId, (scores.get(e.carId) ?? 0) + weightForDepth * sim * e.weight);
    }
  });
  const max = Math.max(...scores.values(), 1e-9);
  return [...scores].map(([imageId, s]) => ({ imageId, score: s / max })).sort((a, b) => b.score - a.score).slice(0, k).filter((r) => r.score > 0);
}

// ---------- tool_2: thinking map composer ----------
let counter = Date.now() % 100000;
const nid = (p: string) => `${p}${(counter++).toString(36)}`;

function next(map: ThinkingMap, nodes: MapNode[], edges: { source: string; target: string }[]): ThinkingMap {
  return { version: map.version + 1, nodes: [...map.nodes, ...nodes], edges: [...map.edges, ...edges] };
}

export function tool2InitMap(kanseiWord: string): ThinkingMap {
  return { version: 1, nodes: [{ id: 'root', type: 'root', label: kanseiWord.toLowerCase().trim() }], edges: [] };
}
export function tool2AddWords(map: ThinkingMap, parent: string, words: string[], round: number): ThinkingMap {
  const nodes = words.map((w): MapNode => ({ id: nid('w'), type: 'word', label: w, status: 'suggested', round }));
  return next(map, nodes, nodes.map((n) => ({ source: parent, target: n.id })));
}
export function tool2AddImages(map: ThinkingMap, parent: string, imageIds: string[], names: Record<string, string>): ThinkingMap {
  const fresh = imageIds.filter((id) => !map.nodes.some((n) => n.type === 'image' && n.imageId === id && map.edges.some((e) => e.source === parent && e.target === n.id)));
  const nodes = fresh.map((id): MapNode => ({ id: nid('i'), type: 'image', label: names[id] ?? id, imageId: id }));
  return next(map, nodes, nodes.map((n) => ({ source: parent, target: n.id })));
}
export function tool2AddFeatures(map: ThinkingMap, features: DesignFeature[], parentType: 'image' | 'imported'): ThinkingMap {
  const nodes: MapNode[] = [];
  const edges: { source: string; target: string }[] = [];
  for (const f of features) {
    const parent = map.nodes.find((n) => n.type === parentType && n.imageId === f.imageId);
    if (!parent) continue;
    const n: MapNode = { id: nid('f'), type: 'feature', label: `${f.component}: ${f.description}`, featureId: f.id };
    nodes.push(n);
    edges.push({ source: parent.id, target: n.id });
  }
  return next(map, nodes, edges);
}
export function tool2MarkFeatures(map: ThinkingMap, featureIds: string[]): ThinkingMap {
  const set = new Set(featureIds);
  return { ...map, version: map.version + 1, nodes: map.nodes.map((n) => n.type === 'feature' ? { ...n, status: n.featureId && set.has(n.featureId) ? 'selected' : undefined } : n) };
}
export function tool2AddGenerated(map: ThinkingMap, imageId: string, label: string, featureIds: string[]): ThinkingMap {
  const n: MapNode = { id: nid('g'), type: 'generated', label, imageId };
  const parents = map.nodes.filter((x) => x.type === 'feature' && x.featureId && featureIds.includes(x.featureId)).map((x) => x.id);
  return next(map, [n], (parents.length ? parents : ['root']).map((p) => ({ source: p, target: n.id })));
}
export function tool2AddImported(map: ThinkingMap, images: { id: string; name: string }[]): ThinkingMap {
  const fresh = images.filter((i) => !map.nodes.some((n) => n.type === 'imported' && n.imageId === i.id));
  const nodes = fresh.map((i): MapNode => ({ id: nid('u'), type: 'imported', label: i.name, imageId: i.id }));
  return next(map, nodes, nodes.map((n) => ({ source: 'root', target: n.id })));
}
export function pathTo(map: ThinkingMap, nodeId: string): MapNode[] {
  const path: MapNode[] = [];
  let cur: string | undefined = nodeId;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const node = map.nodes.find((n) => n.id === cur);
    if (!node) break;
    path.unshift(node);
    cur = map.edges.find((e) => e.target === cur)?.source;
  }
  return path;
}

// ---------- tool_3: comparison layout ----------
function pca2(vecs: number[][]): [number, number][] {
  const n = vecs.length, d = vecs[0]?.length ?? 0;
  const mean = Array.from({ length: d }, (_, j) => vecs.reduce((s, v) => s + v[j], 0) / n);
  const X = vecs.map((v) => v.map((x, j) => x - mean[j]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, (_, j) => Math.sin(j + 1 + c * 7));
    for (let it = 0; it < 100; it++) {
      const proj = X.map((r) => r.reduce((s, x, j) => s + x * w[j], 0));
      let nw = Array.from({ length: d }, (_, j) => X.reduce((s, r, i) => s + r[j] * proj[i], 0));
      for (const p of comps) { const dot = nw.reduce((s, x, j) => s + x * p[j], 0); nw = nw.map((x, j) => x - dot * p[j]); }
      const len = Math.hypot(...nw) || 1;
      w = nw.map((x) => x / len);
    }
    comps.push(w);
  }
  return X.map((r) => [r.reduce((s, x, j) => s + x * comps[0][j], 0), r.reduce((s, x, j) => s + x * comps[1][j], 0)]);
}

export const MODE_AXES: Record<Exclude<ComparisonMode, 'similarity'>, [number, number]> = {
  style: [AXES.findIndex((a) => a[1] === 'modern'), AXES.findIndex((a) => a[1] === 'sporty')],
  feeling: [AXES.findIndex((a) => a[1] === 'luxurious'), AXES.findIndex((a) => a[1] === 'friendly')],
};

export function tool3Layout(mode: ComparisonMode, items: { id: string; group: LayoutPoint['group']; vec: number[] }[]): { points: LayoutPoint[]; xLabel: string; yLabel: string } {
  if (!items.length) return { points: [], xLabel: '', yLabel: '' };
  let coords: [number, number][];
  let xLabel = 'principal component 1', yLabel = 'principal component 2';
  if (mode === 'similarity') {
    coords = items.length > 2 ? pca2(items.map((i) => i.vec)) : items.map((_, i) => [i, 0]);
  } else {
    const [ax, ay] = MODE_AXES[mode];
    coords = items.map((i) => [i.vec[ax], i.vec[ay]]);
    xLabel = `${AXES[ax][0]} ← → ${AXES[ax][1]}`;
    yLabel = `${AXES[ay][0]} ← → ${AXES[ay][1]}`;
  }
  // normalise to [0,1]; fixed axes keep their [-1,1] range
  const norm = (vals: number[]) => {
    if (mode !== 'similarity') return vals.map((v) => (v + 1) / 2);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    return vals.map((v) => (hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo)));
  };
  const xs = norm(coords.map((c) => c[0])), ys = norm(coords.map((c) => c[1]));
  return { points: items.map((it, i) => ({ id: it.id, group: it.group, x: xs[i], y: ys[i] })), xLabel, yLabel };
}

// ---------- tool_4: occlusion relevance ----------
export const GRID = 3;
function viewBox(svg: string): [number, number, number, number] {
  const m = svg.match(/viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)/i);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] : [0, 0, 400, 240];
}
function overlay(svg: string, content: string): string {
  const i = svg.toLowerCase().lastIndexOf('</svg>');
  return svg.slice(0, i) + content + svg.slice(i);
}
/** tool_4 decompose: one masked image per grid cell (cell filled with neutral grey). */
export function tool4Decompose(svg: string): { cell: number; svg: string }[] {
  const [x, y, w, h] = viewBox(svg);
  const out: { cell: number; svg: string }[] = [];
  for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) {
    out.push({ cell: r * GRID + c, svg: overlay(svg, `<rect x="${x + (c * w) / GRID}" y="${y + (r * h) / GRID}" width="${w / GRID}" height="${h / GRID}" fill="#808080"/>`) });
  }
  return out;
}
/** tool_4 evaluate: relevance of each cell = drop in keyword similarity when the cell is masked. */
export function tool4Evaluate(fullVec: number[], maskedVecs: number[][], keywordVec: number[]): number[] {
  const base = cosine(fullVec, keywordVec);
  const drops = maskedVecs.map((v) => Math.max(0, base - cosine(v, keywordVec)));
  const max = Math.max(...drops, 1e-9);
  return drops.map((d) => (max > 1e-6 ? d / max : 0));
}
/** tool_4 translate: relevance heatmap overlaid on the image. */
export function tool4Heatmap(svg: string, relevance: number[]): string {
  const [x, y, w, h] = viewBox(svg);
  const cells = relevance.map((v, i) => {
    const r = Math.floor(i / GRID), c = i % GRID;
    const hue = 240 - 240 * v; // blue (low) → red (high)
    return `<rect x="${x + (c * w) / GRID}" y="${y + (r * h) / GRID}" width="${w / GRID}" height="${h / GRID}" fill="hsl(${hue},90%,50%)" opacity="${0.15 + 0.45 * v}"/>`;
  });
  return overlay(svg, `<g>${cells.join('')}</g>`);
}
