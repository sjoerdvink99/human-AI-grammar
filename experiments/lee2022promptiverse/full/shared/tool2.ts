// tool_2 — knowledge graph traversal and scaffolding prompt generation framework.
// Fully deterministic: templates over knowledge triplets.
import { RELATION_INFO, type LearningPattern, type RelationClass } from './relations';
import type {
  Elicit,
  KGEdge,
  KnowledgeGraph,
  PromptDyad,
  ScaffoldTurn,
  ScaffoldingPrompt,
  SinglePrompt,
  TraversalPath,
  Triplet,
} from './types';

// ---------- single prompts from triplets ----------

const ELICIT_TAIL: Record<RelationClass, (h: string) => string> = {
  is_a: (h) => `What broader category does ${h} belong to?`,
  part_of: (h) => `${cap(h)} is a component of which larger concept?`,
  example_of: (h) => `${cap(h)} is an example of what concept?`,
  has_property: (h) => `What is a key property of ${h}?`,
  used_for: (h) => `What is ${h} used for?`,
  causes: (h) => `What does ${h} lead to?`,
  prerequisite_of: (h) => `Which concept builds on an understanding of ${h}?`,
  contrasts_with: (h) => `What concept is ${h} often contrasted with?`,
};

const ELICIT_HEAD: Record<RelationClass, (t: string) => string> = {
  is_a: (t) => `Name a specific kind of ${t}.`,
  part_of: (t) => `What is one component of ${t}?`,
  example_of: (t) => `Can you give an example of ${t}?`,
  has_property: (t) => `Which concept is characterised by ${t}?`,
  used_for: (t) => `What can be used for ${t}?`,
  causes: (t) => `What causes ${t}?`,
  prerequisite_of: (t) => `What do you need to understand before learning about ${t}?`,
  contrasts_with: (t) => `Which concept stands in contrast to ${t}?`,
};

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function statement(t: Triplet): string {
  return `${cap(t.head)} ${RELATION_INFO[t.relation].phrase} ${t.tail}.`;
}

function tripletKey(t: Triplet) {
  return `${t.head}|${t.relation}|${t.tail}`;
}

export function singlePrompt(t: Triplet, elicit: Elicit): SinglePrompt {
  const id = `${tripletKey(t)}|${elicit}`;
  if (elicit === 'tail') return { id, triplet: t, elicit, question: ELICIT_TAIL[t.relation](t.head), answer: t.tail };
  if (elicit === 'head') return { id, triplet: t, elicit, question: ELICIT_HEAD[t.relation](t.tail), answer: t.head };
  return { id, triplet: t, elicit, question: `How is ${t.head} related to ${t.tail}?`, answer: statement(t) };
}

/** Process 3 — [tool_2 generate]: prompt_preview_1 from entity_pair_1 + relation_class_1. */
export function generatePromptPreview(head: string, relation: RelationClass, tail: string): SinglePrompt {
  return singlePrompt({ head, relation, tail }, 'tail');
}

// ---------- traversal ----------

function toTriplet(graph: KnowledgeGraph, e: KGEdge): Triplet {
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id;
  return { head: label(e.source), relation: e.relation, tail: label(e.target), edgeId: e.id };
}

/**
 * Pattern assignment for two adjacent triplets:
 * 1. both point to the same tail (converging)          → combinatorial
 * 2. both relations are superordinate (is_a / part_of)  → superordinate
 * 3. any correlative relation                           → correlative
 * 4. otherwise                                          → derivative
 */
export function classifyPath(a: KGEdge, b: KGEdge): LearningPattern {
  if (a.target === b.target && a.source !== b.source) return 'combinatorial';
  const pa = RELATION_INFO[a.relation].pattern;
  const pb = RELATION_INFO[b.relation].pattern;
  if (pa === 'superordinate' && pb === 'superordinate') return 'superordinate';
  if (pa === 'correlative' || pb === 'correlative') return 'correlative';
  return 'derivative';
}

/** Process 5 — [tool_2 select]: knowledge_graph_1 → traversal_paths_1 (pairs of adjacent triplets). */
export function traverseGraph(graph: KnowledgeGraph): TraversalPath[] {
  const paths: TraversalPath[] = [];
  const E = graph.edges;
  for (let i = 0; i < E.length; i++) {
    for (let j = i + 1; j < E.length; j++) {
      const a = E[i];
      const b = E[j];
      const shared = [a.source, a.target].filter((x) => x === b.source || x === b.target);
      if (shared.length !== 1) continue; // need exactly one pivot (ignore parallel edges)
      const pivotId = shared[0];
      // order so a chain reads head→pivot→tail where possible
      let first = a;
      let second = b;
      if (a.source === pivotId && b.target === pivotId) [first, second] = [b, a];
      const pattern = classifyPath(first, second);
      const pivot = graph.nodes.find((n) => n.id === pivotId)?.label ?? pivotId;
      paths.push({
        id: `p${paths.length + 1}`,
        pattern,
        pivot,
        triplets: [toTriplet(graph, first), toTriplet(graph, second)],
      });
    }
  }
  return paths;
}

/** Process 5 — [tool_2 generate]: traversal_paths_1 → single_prompts_1 (every triplet × elicit). */
export function generateSinglePrompts(paths: TraversalPath[]): SinglePrompt[] {
  const seen = new Map<string, SinglePrompt>();
  for (const p of paths)
    for (const t of p.triplets)
      for (const e of ['tail', 'head', 'relation'] as Elicit[]) {
        const sp = singlePrompt(t, e);
        if (!seen.has(sp.id)) seen.set(sp.id, sp);
      }
  return [...seen.values()];
}

function elicitFor(t: Triplet, pivot: string, wantPivot: boolean): Elicit {
  const pivotIsHead = t.head === pivot;
  if (wantPivot) return pivotIsHead ? 'head' : 'tail';
  return pivotIsHead ? 'tail' : 'head';
}

function find(singles: SinglePrompt[], t: Triplet, e: Elicit): SinglePrompt {
  const id = `${tripletKey(t)}|${e}`;
  return singles.find((s) => s.id === id) ?? singlePrompt(t, e);
}

/**
 * Process 5 — [tool_2 compose]: single_prompts_1 → prompt_dyads_1.
 * A dyad is coherent: the first question's answer is the pivot concept, which the second
 * question then provides. Both directions through the path are produced.
 */
export function composeDyads(paths: TraversalPath[], singles: SinglePrompt[]): PromptDyad[] {
  const dyads: PromptDyad[] = [];
  for (const p of paths) {
    const orders: [Triplet, Triplet][] = [p.triplets, [p.triplets[1], p.triplets[0]]];
    orders.forEach(([t1, t2], k) => {
      dyads.push({
        id: `${p.id}-d${k + 1}`,
        pathId: p.id,
        pattern: p.pattern,
        first: find(singles, t1, elicitFor(t1, p.pivot, true)),
        second: find(singles, t2, elicitFor(t2, p.pivot, false)),
      });
    });
  }
  return dyads;
}

function other(t: Triplet, pivot: string) {
  return t.head === pivot ? t.tail : t.head;
}

function opener(pattern: LearningPattern, start: string, pivot: string): string {
  switch (pattern) {
    case 'superordinate':
      return `Let's place ${start} in a bigger picture. What do you already know about ${start}?`;
    case 'derivative':
      return `Starting from what you know about ${pivot}, what comes to mind when you think of ${start}?`;
    case 'correlative':
      return `Think about ${start}. What other ideas from the lecture is it connected to?`;
    case 'combinatorial':
      return `We'll combine two ideas. First, how would you describe ${start} in your own words?`;
  }
}

function synthesis(p: TraversalPath, a: string, c: string): { q: string; expected: string } {
  const expected = `${statement(p.triplets[0])} ${statement(p.triplets[1])}`;
  switch (p.pattern) {
    case 'superordinate':
      return { q: `Putting it together: how does ${a} fit into the hierarchy that includes ${p.pivot} and ${c}?`, expected };
    case 'derivative':
      return { q: `Using what you know about ${p.pivot}, what can you conclude about the link between ${a} and ${c}?`, expected };
    case 'correlative':
      return { q: `Explain how ${a} and ${c} are connected through ${p.pivot}.`, expected };
    case 'combinatorial':
      return { q: `How do ${a} and ${c} together contribute to ${p.pivot}?`, expected };
  }
}

function turnFromPrompt(sp: SinglePrompt): ScaffoldTurn {
  const t = sp.triplet;
  const all = { head: t.head, tail: t.tail, relation: RELATION_INFO[t.relation].label };
  const elicited = sp.elicit === 'relation' ? [all.relation] : [all[sp.elicit]];
  const provided = (['head', 'tail', 'relation'] as Elicit[]).filter((k) => k !== sp.elicit).map((k) => all[k]);
  return { role: 'step', question: sp.question, expected: sp.answer, provided, elicited };
}

/**
 * Process 5 — [tool_2 compose]: prompt_dyads_1 → scaffolding_prompts_1.
 * Each dyad becomes an opener → two steps → synthesis sequence. An extra "relational" variant
 * provides both concepts of each triplet and elicits the relations instead, so sequences
 * differ in which knowledge elements are provided or elicited.
 */
export function composeScaffolds(dyads: PromptDyad[], paths: TraversalPath[]): ScaffoldingPrompt[] {
  const out: ScaffoldingPrompt[] = [];
  const seen = new Set<string>();
  const push = (s: ScaffoldingPrompt) => {
    const key = s.turns.map((t) => t.question).join('§');
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  };
  for (const d of dyads) {
    const p = paths.find((x) => x.id === d.pathId);
    if (!p) continue;
    const start = other(d.first.triplet, p.pivot);
    const end = other(d.second.triplet, p.pivot);
    const syn = synthesis(p, start, end);
    push({
      id: `${d.id}-s`,
      pattern: d.pattern,
      pathId: p.id,
      variant: `elicit ${p.pivot}, then ${end}`,
      turns: [
        { role: 'opener', question: opener(p.pattern, start, p.pivot), expected: '(open answer)', provided: [start], elicited: [] },
        turnFromPrompt(d.first),
        turnFromPrompt(d.second),
        { role: 'synthesis', question: syn.q, expected: syn.expected, provided: [start, end], elicited: [p.pivot] },
      ],
    });
  }
  for (const p of paths) {
    const [t1, t2] = p.triplets;
    const a = other(t1, p.pivot);
    const c = other(t2, p.pivot);
    const syn = synthesis(p, a, c);
    push({
      id: `${p.id}-r`,
      pattern: p.pattern,
      pathId: p.id,
      variant: 'elicit relations',
      turns: [
        { role: 'opener', question: opener(p.pattern, p.pivot, p.pivot), expected: '(open answer)', provided: [p.pivot], elicited: [] },
        turnFromPrompt(singlePrompt(t1, 'relation')),
        turnFromPrompt(singlePrompt(t2, 'relation')),
        { role: 'synthesis', question: syn.q, expected: syn.expected, provided: [a, p.pivot, c], elicited: [] },
      ],
    });
  }
  return out;
}

/** Whole process 5 pipeline, exposing every intermediate representation. */
export function runScaffoldingPipeline(graph: KnowledgeGraph) {
  const traversalPaths = traverseGraph(graph);
  const singlePrompts = generateSinglePrompts(traversalPaths);
  const promptDyads = composeDyads(traversalPaths, singlePrompts);
  const scaffoldingPrompts = composeScaffolds(promptDyads, traversalPaths);
  return { traversalPaths, singlePrompts, promptDyads, scaffoldingPrompts };
}
