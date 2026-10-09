// Deterministic [tool …] steps over the outline (r9) and draft (r13).
import type { Draft, DraftSection, DraftSpan, NodeRef, OutlineNode, PointGroup } from "./types";

let counter = 0;
export function newId(): string {
  counter += 1;
  return `n${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function node(text: string, children: OutlineNode[] = [], source: OutlineNode["source"] = "model"): OutlineNode {
  return { id: newId(), text, children, source };
}

export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

/** P1 [tool compose] r5* + r8* → r9: topic root, chosen ideas as sections, chosen points beneath. */
export function composeOutline(topic: string, groups: PointGroup[], chosenPoints: Record<string, string[]>): OutlineNode {
  return node(
    topic,
    groups.map((g) => node(g.idea, (chosenPoints[g.idea] ?? []).map((p) => node(p)))),
  );
}

export function findNode(root: OutlineNode, id: string): OutlineNode | undefined {
  if (root.id === id) return root;
  for (const c of root.children) {
    const f = findNode(c, id);
    if (f) return f;
  }
  return undefined;
}

export function findParent(root: OutlineNode, id: string): OutlineNode | undefined {
  for (const c of root.children) {
    if (c.id === id) return root;
    const f = findParent(c, id);
    if (f) return f;
  }
  return undefined;
}

/** Return a new tree with `fn` applied to the node with `id`. */
export function updateNode(root: OutlineNode, id: string, fn: (n: OutlineNode) => OutlineNode | null): OutlineNode {
  const walk = (n: OutlineNode): OutlineNode | null => {
    if (n.id === id) return fn(clone(n));
    const children: OutlineNode[] = [];
    for (const c of n.children) {
      const r = walk(c);
      if (r) children.push(r);
    }
    return { ...n, children };
  };
  return walk(root) ?? root;
}

export function addChildren(root: OutlineNode, parentId: string, texts: string[], source: OutlineNode["source"] = "model"): OutlineNode {
  return updateNode(root, parentId, (n) => ({ ...n, children: [...n.children, ...texts.map((t) => node(t, [], source))] }));
}

/** Insert new siblings right after `afterId`. Returns the tree and the new node ids. */
export function addSiblingsAfter(root: OutlineNode, afterId: string, texts: string[]): { outline: OutlineNode; ids: string[] } {
  const parent = findParent(root, afterId);
  if (!parent) return { outline: root, ids: [] };
  const fresh = texts.map((t) => node(t));
  const outline = updateNode(root, parent.id, (p) => {
    const i = p.children.findIndex((c) => c.id === afterId);
    const children = [...p.children];
    children.splice(i + 1, 0, ...fresh);
    return { ...p, children };
  });
  return { outline, ids: fresh.map((f) => f.id) };
}

/** Section id = the main-idea ancestor (depth 1) of a node, or the node itself if it is one. */
export function sectionIdOf(root: OutlineNode, id: string): string | undefined {
  for (const s of root.children) if (s.id === id || findNode(s, id)) return s.id;
  return undefined;
}

export function outlineToText(n: OutlineNode, depth = 0): string {
  const line = `${"  ".repeat(depth)}- ${n.text}${n.note ? `  (note: ${n.note})` : ""}`;
  return [line, ...n.children.map((c) => outlineToText(c, depth + 1))].join("\n");
}

/** P4/P5/P7/P9 [tool compose] r12* or r15* or r28* or r41* → r13: merge generated texts into the draft in outline order. */
export function composeDraft(outline: OutlineNode, previous: Draft, generated: { nodeId: string; text: string }[]): Draft {
  const gen = new Map(generated.map((g) => [g.nodeId, g.text]));
  const prev = new Map(previous.map((s) => [s.nodeId, s]));
  const out: DraftSection[] = [];
  for (const s of outline.children) {
    const text = gen.get(s.id) ?? prev.get(s.id)?.text;
    if (text === undefined) continue;
    out.push({ nodeId: s.id, heading: s.text, text });
  }
  return out;
}

/** Signature of a section's subtree, used to find sections whose outline changed since drafting (P5). */
export function sectionSignature(n: OutlineNode): string {
  return JSON.stringify([n.text, n.children.map(sectionSignature)]);
}

/** [tool modify] replace a span inside a section. */
export function replaceSpan(draft: Draft, span: DraftSpan, replacement: string): Draft {
  return draft.map((s) =>
    s.nodeId === span.nodeId ? { ...s, text: s.text.slice(0, span.start) + replacement + s.text.slice(span.end) } : s,
  );
}

export function replaceSectionText(draft: Draft, nodeId: string, text: string): Draft {
  return draft.map((s) => (s.nodeId === nodeId ? { ...s, text } : s));
}

/** P10 [tool extract] r42 → r43*: nodes related to an edited node (parent, siblings, descendants). */
export function extractRelated(root: OutlineNode, id: string): NodeRef[] {
  const target = findNode(root, id);
  if (!target) return [];
  const out: NodeRef[] = [];
  const parent = findParent(root, id);
  if (parent && parent.id !== root.id) out.push({ nodeId: parent.id, text: parent.text, relation: "parent" });
  const walk = (n: OutlineNode, rel: string) => {
    for (const c of n.children) {
      out.push({ nodeId: c.id, text: c.text, relation: rel });
      walk(c, "descendant");
    }
  };
  walk(target, "child");
  if (parent) for (const s of parent.children) if (s.id !== id) out.push({ nodeId: s.id, text: s.text, relation: "sibling" });
  return out;
}

/** P15 [tool match] r60 (draft span) → r61 (node record): the outline node whose words best overlap the span. */
export function matchSpanToNode(root: OutlineNode, span: DraftSpan): NodeRef | undefined {
  const section = findNode(root, span.nodeId);
  if (!section) return undefined;
  const words = tokens(span.text);
  let best: OutlineNode = section;
  let bestScore = 0;
  const walk = (n: OutlineNode) => {
    const nw = tokens(n.text);
    const score = nw.size ? [...nw].filter((w) => words.has(w)).length / nw.size : 0;
    if (score > bestScore) {
      best = n;
      bestScore = score;
    }
    n.children.forEach(walk);
  };
  section.children.forEach(walk);
  return { nodeId: best.id, text: best.text, relation: best.id === section.id ? "section" : "point" };
}

/** P16 [tool match] r62 (node record) → r63 (draft span): the sentence in its section that best matches the node. */
export function matchNodeToSpan(root: OutlineNode, draft: Draft, ref: NodeRef): DraftSpan | undefined {
  const sid = sectionIdOf(root, ref.nodeId);
  const sec = draft.find((s) => s.nodeId === sid);
  if (!sec) return undefined;
  if (sid === ref.nodeId) return { nodeId: sec.nodeId, start: 0, end: sec.text.length, text: sec.text };
  const words = tokens(ref.text);
  const re = /[^.!?]+[.!?]*\s*/g;
  let m: RegExpExecArray | null;
  let best: DraftSpan | undefined;
  let bestScore = -1;
  while ((m = re.exec(sec.text))) {
    const sw = tokens(m[0]);
    const score = [...words].filter((w) => sw.has(w)).length;
    if (score > bestScore) {
      bestScore = score;
      best = { nodeId: sec.nodeId, start: m.index, end: m.index + m[0].trimEnd().length, text: m[0].trim() };
    }
  }
  return best;
}

const STOP = new Set("the a an and or of to in on for with is are be as by it that this from at was were can will".split(" "));
function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => w.replace(/(ing|ed|es|s)$/, "")),
  );
}
