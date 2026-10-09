// tool_4 (concept part): concept clustering into a hierarchy and the edit operations applied to it.
import type { ConceptNode, ConceptVector, EditRequest } from '../../shared/types.ts';
import type { Embeddings } from './embeddings.ts';
import { cosine, kmeans, mean, type Vec } from './linalg.ts';

export const PALETTE = [
  '#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948',
  '#b07aa1', '#ff9da7', '#9c755f', '#3d9970', '#7f63b8', '#d4a017',
  '#2f6690', '#c85200', '#6b8e23', '#a0522d',
];

function mix(hex: string, toward: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = p(hex);
  const b = p(toward);
  return '#' + a.map((x, i) => Math.round(x + (b[i] - x) * t).toString(16).padStart(2, '0')).join('');
}

/** Deterministic colouring: top-level concepts keep distinct palette colours; descendants get tints of their root. */
export function recolor(nodes: ConceptNode[]): ConceptNode[] {
  const used = new Set<string>();
  const tops = nodes.filter((n) => n.parentId === null);
  for (const t of tops) {
    if (!PALETTE.includes(t.color) || used.has(t.color)) {
      t.color = PALETTE.find((c) => !used.has(c)) ?? PALETTE[used.size % PALETTE.length];
    }
    used.add(t.color);
  }
  const byParent = childrenMap(nodes);
  const visit = (n: ConceptNode, depth: number) => {
    (byParent.get(n.id) ?? []).forEach((c, i) => {
      c.color = mix(n.color, i % 2 === 0 ? '#ffffff' : '#000000', 0.18 + 0.08 * depth);
      visit(c, depth + 1);
    });
  };
  tops.forEach((t) => visit(t, 0));
  return nodes;
}

export function childrenMap(nodes: ConceptNode[]): Map<string, ConceptNode[]> {
  const m = new Map<string, ConceptNode[]>();
  for (const n of nodes) {
    if (n.parentId === null) continue;
    if (!m.has(n.parentId)) m.set(n.parentId, []);
    m.get(n.parentId)!.push(n);
  }
  return m;
}

export function descendants(nodes: ConceptNode[], id: string): ConceptNode[] {
  const cm = childrenMap(nodes);
  const out: ConceptNode[] = [];
  const stack = [...(cm.get(id) ?? [])];
  while (stack.length) {
    const n = stack.pop()!;
    out.push(n);
    stack.push(...(cm.get(n.id) ?? []));
  }
  return out;
}

/** All words of a concept including its sub-concepts. */
export function allWords(nodes: ConceptNode[], id: string): string[] {
  const n = nodes.find((x) => x.id === id);
  if (!n) return [];
  return [...n.words, ...descendants(nodes, id).flatMap((d) => d.words)];
}

export function rootOf(nodes: ConceptNode[], id: string): ConceptNode | undefined {
  let n = nodes.find((x) => x.id === id);
  while (n && n.parentId) n = nodes.find((x) => x.id === n!.parentId);
  return n;
}

export function wordOwner(nodes: ConceptNode[]): Map<string, ConceptNode> {
  const m = new Map<string, ConceptNode>();
  for (const n of nodes) for (const w of n.words) m.set(w, n);
  return m;
}

function nextId(nodes: ConceptNode[]): string {
  const max = nodes.reduce((m, n) => Math.max(m, parseInt(n.id.slice(1), 10) || 0), 0);
  return `c${max + 1}`;
}

function bestName(words: string[], scores: Record<string, number>): string {
  return [...words].sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0) || a.localeCompare(b))[0] ?? 'concept';
}

/**
 * tool_4 assign: concept_vectors_2 (+ positions, scores) → concept_hierarchy_1.
 * Each concept becomes a top-level node; concepts large enough are clustered (2-means on embeddings) into sub-concepts.
 */
export function buildHierarchy(
  concepts: ConceptVector[],
  emb: Embeddings,
  scores: Record<string, number>,
  { splitAt = 12, minChild = 4, minGain = Number(process.env.SPLIT_MIN_GAIN ?? 0.06) } = {},
): ConceptNode[] {
  const nodes: ConceptNode[] = [];
  const seen = new Set<string>();
  let id = 0;
  for (const c of concepts) {
    const words = c.words.map((w) => w.word).filter((w) => !seen.has(w));
    words.forEach((w) => seen.add(w));
    if (!words.length) continue;
    const parent: ConceptNode = { id: `c${++id}`, name: c.name, parentId: null, words, color: '' };
    nodes.push(parent);
    const withVec = words.filter((w) => emb.has(w));
    if (withVec.length >= splitAt) {
      const assign = kmeans(withVec.map((w) => emb.get(w) as Vec), 2, 13);
      const groups = [0, 1].map((g) => withVec.filter((_, i) => assign[i] === g));
      const gain =
        groups.reduce((s, g) => s + g.length * cohesionOf(g, emb), 0) / withVec.length - cohesionOf(withVec, emb);
      if (process.env.DEBUG_SPLIT) console.log('[split]', c.name, gain.toFixed(3));
      if (groups.every((g) => g.length >= minChild) && gain >= minGain) {
        const noVec = words.filter((w) => !emb.has(w));
        parent.words = noVec;
        for (const g of groups) {
          nodes.push({ id: `c${++id}`, name: centralName(g, emb, scores), parentId: parent.id, words: g, color: '' });
        }
      }
    }
  }
  return recolor(nodes);
}

/** Mean cosine of words to their centroid. */
export function cohesionOf(words: string[], emb: Embeddings): number {
  const vs = words.map((w) => emb.get(w)).filter((v): v is Vec => !!v);
  if (!vs.length) return 0;
  const c = mean(vs);
  return vs.reduce((s, v) => s + cosine(v, c), 0) / vs.length;
}

/** Name a word cluster by its most central, descriptive word. */
export function centralName(words: string[], emb: Embeddings, scores: Record<string, number>): string {
  const vs = words.filter((w) => emb.has(w));
  if (!vs.length) return bestName(words, scores);
  const c = mean(vs.map((w) => emb.get(w)!));
  return [...vs].sort(
    (a, b) =>
      cosine(emb.get(b)!, c) * (0.4 + 0.6 * (scores[b] ?? 0)) - cosine(emb.get(a)!, c) * (0.4 + 0.6 * (scores[a] ?? 0)) ||
      a.localeCompare(b),
  )[0];
}

function pruneEmpty(nodes: ConceptNode[]): ConceptNode[] {
  let changed = true;
  let out = nodes;
  while (changed) {
    const cm = childrenMap(out);
    const keep = out.filter((n) => n.words.length > 0 || (cm.get(n.id)?.length ?? 0) > 0);
    changed = keep.length !== out.length;
    out = keep;
  }
  return out;
}

export class EditError extends Error {}

/** tool_4 modify: apply one edit_action to the concept hierarchy. Returns a new hierarchy (input not mutated). */
export function applyEdit(input: ConceptNode[], req: EditRequest, scores: Record<string, number>): ConceptNode[] {
  let nodes: ConceptNode[] = input.map((n) => ({ ...n, words: [...n.words] }));
  const words = [...new Set(req.words)];
  if (!words.length) throw new EditError('Select at least one word first.');
  const owner = wordOwner(nodes);
  const owners =
    req.action === 'merge' && req.conceptIds?.length
      ? nodes.filter((n) => req.conceptIds!.includes(n.id))
      : [...new Set(words.map((w) => owner.get(w)).filter((n): n is ConceptNode => !!n))];
  const byId = (id: string | null | undefined) => nodes.find((n) => n.id === id);
  const detach = (ws: string[]) => {
    const set = new Set(ws);
    for (const n of nodes) n.words = n.words.filter((w) => !set.has(w));
  };
  // the concept owning most of the selection
  const mainOwner = () => {
    const counts = new Map<ConceptNode, number>();
    for (const w of words) {
      const o = owner.get(w);
      if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const selectsWhole = (n: ConceptNode) => {
    const set = new Set(words);
    return n.words.length > 0 && n.words.every((w) => set.has(w));
  };

  switch (req.action) {
    case 'reassign': {
      const target = byId(req.targetId);
      if (!target) throw new EditError('Choose a target concept.');
      detach(words);
      target.words.push(...words);
      break;
    }
    case 'remove': {
      if (!owners.length) throw new EditError('The selected words are not in any concept.');
      detach(words);
      break;
    }
    case 'split': {
      const o = mainOwner();
      detach(words);
      nodes.push({
        id: nextId(nodes),
        name: req.name?.trim() || bestName(words, scores),
        parentId: o ? o.parentId : null,
        words,
        color: '',
      });
      break;
    }
    case 'merge': {
      if (!owners.length) throw new EditError('Select words from at least one concept.');
      if (owners.length === 1 && words.every((w) => owner.has(w)) && !req.conceptIds?.length)
        throw new EditError('Select words from two or more concepts (or add unassigned words) to merge.');
      const target =
        (req.targetId && owners.find((o) => o.id === req.targetId)) ||
        [...owners].sort((a, b) => b.words.length - a.words.length || a.id.localeCompare(b.id))[0];
      const others = owners.filter((o) => o !== target);
      const otherIds = new Set(others.map((o) => o.id));
      // the merge must not make a concept its own ancestor
      const targetAncestors = new Set<string>();
      for (let p = target.parentId; p; p = byId(p)?.parentId ?? null) targetAncestors.add(p);
      for (const o of others) {
        if (targetAncestors.has(o.id)) {
          // merging an ancestor into a descendant: lift target to the ancestor's place
          target.parentId = o.parentId;
          targetAncestors.delete(o.id);
        }
        target.words.push(...o.words);
        o.words = [];
      }
      for (const n of nodes) if (n.parentId && otherIds.has(n.parentId) && n !== target) n.parentId = target.id;
      nodes = nodes.filter((n) => !otherIds.has(n.id));
      // unassigned selected words join the merged concept
      const unassigned = req.conceptIds?.length ? [] : words.filter((w) => !owner.has(w));
      target.words.push(...unassigned);
      break;
    }
    case 'promote': {
      const o = mainOwner();
      if (!o) throw new EditError('The selected words are not in any concept.');
      const parent = byId(o.parentId);
      if (selectsWhole(o) && owners.length === 1) {
        if (!parent) throw new EditError(`"${o.name}" is already a top-level concept.`);
        o.parentId = parent.parentId; // move the concept one level up
      } else {
        detach(words);
        nodes.push({
          id: nextId(nodes),
          name: req.name?.trim() || bestName(words, scores),
          parentId: parent ? parent.parentId : null,
          words,
          color: '',
        });
      }
      break;
    }
    case 'demote': {
      const o = mainOwner();
      if (!o) throw new EditError('The selected words are not in any concept.');
      const target = byId(req.targetId);
      if (target) {
        if (target.id === o.id || descendants(nodes, o.id).some((d) => d.id === target.id)) {
          throw new EditError('A concept cannot be placed under itself or its own sub-concept.');
        }
        if (selectsWhole(o) && owners.length === 1) o.parentId = target.id;
        else {
          detach(words);
          nodes.push({ id: nextId(nodes), name: req.name?.trim() || bestName(words, scores), parentId: target.id, words, color: '' });
        }
      } else {
        if (selectsWhole(o)) throw new EditError('Choose a concept to place this concept under.');
        detach(words);
        nodes.push({ id: nextId(nodes), name: req.name?.trim() || bestName(words, scores), parentId: o.id, words, color: '' });
      }
      break;
    }
    default:
      throw new EditError(`Unknown action ${(req as EditRequest).action}`);
  }
  return recolor(pruneEmpty(nodes));
}
