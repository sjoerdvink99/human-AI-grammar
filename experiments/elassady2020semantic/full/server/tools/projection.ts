// tool_3: dimension reduction and a concept-anchored projection of words into 2-D.
import type { ConceptNode, WordPositions } from '../../shared/types.ts';
import { allWords, childrenMap, wordOwner } from './concepts.ts';
import type { Embeddings } from './embeddings.ts';
import { centroidOf } from './expand.ts';
import { classicalMDS, cosine, pca2, type Vec } from './linalg.ts';

type P = [number, number];

function hash01(s: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function placeGroup(vectors: (Vec | null)[], radius: number, center: P, minSep: number): P[] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [center];
  const D = vectors.map((a) => vectors.map((b) => (a && b ? Math.max(0, 1 - cosine(a, b)) : 1)));
  let pts = classicalMDS(D);
  // normalise into radius
  const r = Math.max(1e-9, ...pts.map(([x, y]) => Math.hypot(x, y)));
  pts = pts.map(([x, y]) => [(x / r) * radius, (y / r) * radius]);
  // fallback to a circle when MDS collapses
  if (pts.every(([x, y]) => Math.hypot(x, y) < radius * 0.05))
    pts = pts.map((_, i) => [Math.cos((2 * Math.PI * i) / n) * radius, Math.sin((2 * Math.PI * i) / n) * radius]);
  // separate anchors that are too close
  for (let it = 0; it < 60; it++) {
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pts[j][0] - pts[i][0];
        const dy = pts[j][1] - pts[i][1];
        const d = Math.hypot(dx, dy) || 1e-6;
        if (d < minSep) {
          const push = (minSep - d) / 2;
          const ux = dx / d || hash01(String(i)) - 0.5;
          const uy = dy / d || hash01(String(j)) - 0.5;
          pts[i] = [pts[i][0] - ux * push, pts[i][1] - uy * push];
          pts[j] = [pts[j][0] + ux * push, pts[j][1] + uy * push];
        }
      }
  }
  return pts.map(([x, y]) => [x + center[0], y + center[1]]);
}

function softmaxMix(v: Vec, anchors: { c: Vec | null; p: P }[], temp: number): P {
  const sims = anchors.map((a) => (a.c ? cosine(v, a.c) : -1));
  const mx = Math.max(...sims);
  const w = sims.map((s) => Math.exp((s - mx) / temp));
  const tot = w.reduce((s, x) => s + x, 0) || 1;
  let x = 0;
  let y = 0;
  anchors.forEach((a, i) => {
    x += (w[i] / tot) * a.p[0];
    y += (w[i] / tot) * a.p[1];
  });
  return [x, y];
}

/**
 * tool_3 translate: concept_hierarchy (or concept_vectors) + word_embeddings → word_positions.
 * Concepts are anchored with MDS on their centroid distances; sub-concepts orbit their parent;
 * each word sits near its concept anchor (local PCA offset) and is pulled toward semantically similar concepts.
 * Coordinates are in roughly [-1, 1].
 */
export function projectWords(nodes: ConceptNode[], words: string[], emb: Embeddings): WordPositions {
  const anchor = new Map<string, P>();
  const centroid = new Map<string, Vec | null>();
  for (const n of nodes) centroid.set(n.id, centroidOf(allWords(nodes, n.id), emb));
  const cm = childrenMap(nodes);
  const tops = nodes.filter((n) => n.parentId === null);
  const topPts = placeGroup(tops.map((t) => centroid.get(t.id) ?? null), 1, [0, 0], 0.8);
  // canvases are wider than tall: stretch the concept layout horizontally
  tops.forEach((t, i) => anchor.set(t.id, [topPts[i][0] * 1.45, topPts[i][1]]));
  const placeChildren = (parent: ConceptNode, radius: number) => {
    const kids = cm.get(parent.id) ?? [];
    if (!kids.length) return;
    const pts = placeGroup(kids.map((k) => centroid.get(k.id) ?? null), radius, anchor.get(parent.id)!, radius * 0.9);
    if (kids.length === 1) {
      const a = anchor.get(parent.id)!;
      pts[0] = [a[0] + radius * 0.7, a[1] + radius * 0.3];
    }
    kids.forEach((k, i) => {
      anchor.set(k.id, pts[i]);
      placeChildren(k, radius * 0.55);
    });
  };
  tops.forEach((t) => placeChildren(t, 0.2));

  const owner = wordOwner(nodes);
  const pos: WordPositions = {};
  const topAnchors = tops.map((t) => ({ c: centroid.get(t.id) ?? null, p: anchor.get(t.id)! }));
  const allAnchors = nodes.map((n) => ({ c: centroid.get(n.id) ?? null, p: anchor.get(n.id)! }));

  // assigned words: local PCA layout around the node anchor
  for (const n of nodes) {
    const ws = n.words.filter((w) => words.includes(w));
    if (!ws.length) continue;
    const withVec = ws.filter((w) => emb.has(w));
    const local = pca2(withVec.map((w) => emb.get(w)!));
    const r = Math.max(1e-9, ...local.map(([x, y]) => Math.hypot(x, y)));
    const spread = (n.parentId ? 0.07 : 0.1) + 0.02 * Math.sqrt(ws.length);
    const a = anchor.get(n.id)!;
    withVec.forEach((w, i) => {
      const own: P = [a[0] + (local[i][0] / r) * spread, a[1] + (local[i][1] / r) * spread];
      const pull = softmaxMix(emb.get(w)!, topAnchors, 0.08);
      pos[w] = { x: 0.9 * own[0] + 0.1 * pull[0], y: 0.9 * own[1] + 0.1 * pull[1] };
    });
    ws.filter((w) => !emb.has(w)).forEach((w) => {
      const ang = hash01(w) * Math.PI * 2;
      pos[w] = { x: a[0] + Math.cos(ang) * spread * 0.6, y: a[1] + Math.sin(ang) * spread * 0.6 };
    });
  }
  // unassigned words: between the concepts they resemble
  for (const w of words) {
    if (owner.has(w) || pos[w]) continue;
    const v = emb.get(w);
    const base: P = v && allAnchors.length ? softmaxMix(v, allAnchors, 0.06) : [0, 0];
    const ang = hash01(w, 3) * Math.PI * 2;
    const rad = 0.04 + 0.08 * hash01(w, 5);
    pos[w] = { x: base[0] + Math.cos(ang) * rad, y: base[1] + Math.sin(ang) * rad };
  }
  relax(pos, 40);
  return pos;
}

/**
 * Label collision relaxation: each word is treated as a rectangle sized by its length
 * (≈ 1 unit = 400 px on screen), and overlapping rectangles are pushed apart along the axis of least overlap.
 */
function relax(pos: WordPositions, iters: number) {
  const keys = Object.keys(pos).sort();
  const hw = keys.map((k) => 0.008 * k.length + 0.012);
  const hh = 0.022;
  for (let it = 0; it < iters; it++) {
    let moved = 0;
    // sort by x for a sweep so only nearby pairs are compared
    const order = keys.map((_, i) => i).sort((a, b) => pos[keys[a]].x - pos[keys[b]].x);
    for (let oi = 0; oi < order.length; oi++) {
      const i = order[oi];
      const a = pos[keys[i]];
      for (let oj = oi + 1; oj < order.length; oj++) {
        const j = order[oj];
        const b = pos[keys[j]];
        const ox = hw[i] + hw[j] - Math.abs(b.x - a.x);
        if (b.x - a.x > hw[i] + 0.25) break;
        if (ox <= 0) continue;
        const oy = 2 * hh - Math.abs(b.y - a.y);
        if (oy <= 0) continue;
        moved++;
        if (oy < ox) {
          const dir = b.y >= a.y ? 1 : -1;
          const push = (oy / 2) * 0.8 * dir || 0.004 * (hash01(keys[i] + keys[j]) - 0.5);
          a.y -= push;
          b.y += push;
        } else {
          const dir = b.x >= a.x ? 1 : -1;
          const push = (ox / 2) * 0.6 * dir;
          a.x -= push;
          b.x += push;
        }
      }
    }
    if (!moved) break;
  }
  for (const k of keys) {
    pos[k].x = Math.round(pos[k].x * 1e4) / 1e4;
    pos[k].y = Math.round(pos[k].y * 1e4) / 1e4;
  }
}
