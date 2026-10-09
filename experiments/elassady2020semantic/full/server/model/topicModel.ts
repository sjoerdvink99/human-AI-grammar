// model_2 train: documents + weighted_keywords (+ concept_hierarchy) → topic_hierarchy.
import type { ConceptNode, Doc, Topic, WeightedKeyword } from '../../shared/types.ts';
import { childrenMap } from '../tools/concepts.ts';
import { documentKeywords, normalizeToken, type TextIndex } from '../tools/text.ts';
import { callModel } from './provider.ts';

const SYSTEM = `You act as a deterministic, keyword-weighted hierarchical topic model.
You read a corpus and a list of keyword weights supplied by an analyst. Higher-weighted keywords must dominate topic definitions;
keywords grouped in the same analyst concept should tend to appear in the same topic; low-weighted keywords should rarely define topics.
You produce a two-level topic hierarchy and assign every document to exactly one leaf topic.
Be systematic and deterministic: the same input must always yield the same output. Reply only with JSON matching the schema.`;

const SCHEMA = {
  type: 'object',
  properties: {
    topics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'unique id like t1, t1.1' },
          label: { type: 'string', description: 'short human-readable label' },
          parent: { type: 'string', description: 'id of the parent topic, or empty string for a top-level topic' },
          keywords: { type: 'array', items: { type: 'string' }, description: '5-10 keywords, most important first' },
        },
        required: ['id', 'label', 'parent', 'keywords'],
      },
    },
    assignments: {
      type: 'array',
      items: {
        type: 'object',
        properties: { doc: { type: 'string' }, topic: { type: 'string' } },
        required: ['doc', 'topic'],
      },
    },
  },
  required: ['topics', 'assignments'],
};

const MAX_DOCS_IN_PROMPT = 300;

export function buildTopicPrompt(docs: Doc[], weighted: WeightedKeyword[], concepts: ConceptNode[]): string {
  const name = new Map(concepts.map((c) => [c.id, c.name]));
  const groups = new Map<string, WeightedKeyword[]>();
  for (const w of weighted) {
    const key = w.conceptId ?? '';
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  const weightText = [...groups.entries()]
    .map(([cid, ws]) => {
      const head = cid ? `Concept "${name.get(cid) ?? cid}"` : 'Not in any concept (low priority)';
      return `${head}: ${ws.slice(0, cid ? 60 : 40).map((w) => `${w.word}=${w.weight.toFixed(2)}`).join(', ')}`;
    })
    .join('\n');
  const docText = docs
    .slice(0, MAX_DOCS_IN_PROMPT)
    .map((d) => `[${d.id}] ${d.title}. ${d.text.replace(/\s+/g, ' ').slice(0, 450)}`)
    .join('\n');
  return `Keyword weights (0-1), grouped by analyst concept:
${weightText}

Documents:
${docText}

Task: build a hierarchical topic model of these ${Math.min(docs.length, MAX_DOCS_IN_PROMPT)} documents.
- 4 to 10 top-level topics; a top-level topic may have 0 to 4 sub-topics (maximum depth 2).
- Each topic has 5-10 keywords that occur in the documents, highest-weighted first.
- Assign every document id to exactly one leaf topic (a topic without sub-topics).
- Labels describe the documents' content only; never mention weights, priorities or concepts in labels.`;
}

/** Score a document against a set of keywords using the steering weights. */
function overlap(index: TextIndex, docId: string, kws: string[], weight: Map<string, number>): number {
  const tf = index.tf.get(docId);
  if (!tf) return 0;
  let s = 0;
  kws.forEach((k, i) => {
    const c = tf.get(k);
    if (c) s += (1 + Math.log(c)) * (weight.get(k) ?? 0.1) * (1 - i * 0.04);
  });
  return s;
}

function bestLeaf(index: TextIndex, docId: string, leaves: Topic[], weight: Map<string, number>): Topic {
  let best = leaves[0];
  let bs = -1;
  for (const t of leaves) {
    const s = overlap(index, docId, t.keywords, weight);
    if (s > bs) {
      bs = s;
      best = t;
    }
  }
  return best;
}

/** Validate and repair the topic hierarchy so it satisfies the representation. */
export function validateTopics(raw: unknown, docs: Doc[], weighted: WeightedKeyword[], index: TextIndex, strict = true): Topic[] {
  const r = raw as { topics?: unknown[]; assignments?: unknown[] };
  if (!Array.isArray(r?.topics) || !r.topics.length) throw new Error('model_2 output has no topics');
  const vocab = new Set(index.df.keys());
  const weight = new Map(weighted.map((w) => [w.word, w.weight]));
  const topics: Topic[] = [];
  const ids = new Set<string>();
  for (const t of r.topics as Record<string, unknown>[]) {
    const id = String(t.id ?? '').trim();
    if (!id || ids.has(id)) continue;
    ids.add(id);
    const kws = [
      ...new Set(
        ((t.keywords as unknown[]) ?? [])
          .map((k) => String(k).toLowerCase().trim())
          .map((k) => (vocab.has(k) ? k : normalizeToken(k)))
          .filter((k) => vocab.has(k)),
      ),
    ].slice(0, 10);
    topics.push({ id, label: String(t.label ?? id).slice(0, 60), parentId: String(t.parent ?? '') || null, keywords: kws, docIds: [] });
  }
  // parents must exist; depth at most 2
  for (const t of topics) if (t.parentId && !ids.has(t.parentId)) t.parentId = null;
  for (const t of topics) {
    const p = topics.find((x) => x.id === t.parentId);
    if (p?.parentId) t.parentId = p.parentId;
  }
  if (topics.filter((t) => !t.parentId).length < 2) throw new Error('model_2 returned fewer than 2 top-level topics');
  const isLeaf = (t: Topic) => !topics.some((x) => x.parentId === t.id);
  const leaves = () => topics.filter(isLeaf);
  // assignments
  const docIds = new Set(docs.map((d) => d.id));
  const assigned = new Map<string, string>();
  for (const a of (r.assignments ?? []) as Record<string, unknown>[]) {
    const d = String(a.doc ?? '').trim().replace(/^\[|\]$/g, '');
    const t = topics.find((x) => x.id === String(a.topic ?? '').trim());
    if (!docIds.has(d) || assigned.has(d) || !t) continue;
    if (isLeaf(t)) assigned.set(d, t.id);
    else assigned.set(d, bestLeaf(index, d, topics.filter((x) => x.parentId === t.id), weight).id);
  }
  const missing = docs.filter((d) => !assigned.has(d.id));
  if (strict && missing.length > docs.length * 0.5 && docs.length <= MAX_DOCS_IN_PROMPT)
    throw new Error(`model_2 left ${missing.length} of ${docs.length} documents unassigned`);
  // fill keywords of thin topics from their documents
  for (const t of topics) {
    if (t.keywords.length >= 3) continue;
    const mine = [...assigned.entries()].filter(([, tid]) => tid === t.id).map(([d]) => d);
    const counts = new Map<string, number>();
    for (const d of mine) for (const k of documentKeywords(index, d, undefined, 6)) counts.set(k.word, (counts.get(k.word) ?? 0) + k.score);
    t.keywords.push(...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w).filter((w) => !t.keywords.includes(w)).slice(0, 6));
  }
  for (const d of missing) assigned.set(d.id, bestLeaf(index, d.id, leaves(), weight).id);
  for (const [d, tid] of assigned) topics.find((t) => t.id === tid)!.docIds.push(d);
  // drop empty leaves (repeat for parents that become empty)
  let pruned = topics;
  for (let i = 0; i < 3; i++) {
    pruned = pruned.filter((t) => t.docIds.length || pruned.some((x) => x.parentId === t.id));
  }
  return pruned;
}

/** Deterministic fallback, used only if the model call fails: one topic per concept, one sub-topic per sub-concept. */
export function fallbackTopics(docs: Doc[], weighted: WeightedKeyword[], concepts: ConceptNode[], index: TextIndex): Topic[] {
  const cm = childrenMap(concepts);
  const wmap = new Map(weighted.map((w) => [w.word, w.weight]));
  const kwOf = (c: ConceptNode) => {
    const ws = [c, ...(cm.get(c.id) ?? [])].flatMap((n) => n.words);
    return ws.sort((a, b) => (wmap.get(b) ?? 0) - (wmap.get(a) ?? 0)).slice(0, 8);
  };
  const topics: Topic[] = [];
  for (const c of concepts.filter((x) => x.parentId === null)) {
    topics.push({ id: `t${c.id}`, label: c.name, parentId: null, keywords: kwOf(c), docIds: [] });
    for (const k of cm.get(c.id) ?? []) topics.push({ id: `t${k.id}`, label: k.name, parentId: `t${c.id}`, keywords: kwOf(k), docIds: [] });
  }
  return validateTopics(
    { topics: topics.map((t) => ({ ...t, parent: t.parentId ?? '' })), assignments: [] },
    docs,
    weighted,
    index,
    false,
  );
}

export async function trainTopicModel(docs: Doc[], weighted: WeightedKeyword[], concepts: ConceptNode[], index: TextIndex) {
  const res = await callModel(
    { step: 'model_2 train', system: SYSTEM, prompt: buildTopicPrompt(docs, weighted, concepts), schema: SCHEMA, timeoutMs: 420_000 },
    (raw) => validateTopics(raw, docs, weighted, index),
  );
  return { topics: res.output, source: res.source };
}
