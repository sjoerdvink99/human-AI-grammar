// tool_6 client-side operations.
import type { CitationContext, OutlineNode, Reference, ThreadNode } from "../../shared/types";

/** [tool_6 select] thread_hierarchy_2 + selected_thread_1 -> supporting_contexts_1 */
export function selectSupportingContexts(thread: ThreadNode | undefined, contexts: Record<string, CitationContext>): CitationContext[] {
  if (!thread) return [];
  return thread.contextIds
    .map((id) => contexts[id])
    .filter(Boolean)
    .sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0));
}

const refKey = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** [tool_6 extract] outline_2 -> references_1 (numbered in order of first appearance) */
export function extractReferences(outline: OutlineNode, contexts: Record<string, CitationContext>): Reference[] {
  const refs = new Map<string, Reference>();
  const visit = (n: OutlineNode) => {
    for (const cid of n.contextIds) {
      const ctx = contexts[cid];
      if (!ctx) continue;
      for (const c of ctx.cited) {
        const key = refKey(c.title);
        if (!key) continue;
        let r = refs.get(key);
        if (!r) {
          r = { n: refs.size + 1, key, title: c.title, authors: c.authors, year: c.year, arxivId: c.arxivId, contextIds: [] };
          refs.set(key, r);
        }
        if (!r.contextIds.includes(cid)) r.contextIds.push(cid);
        if (!r.arxivId && c.arxivId) r.arxivId = c.arxivId;
      }
    }
    n.children.forEach(visit);
  };
  visit(outline);
  return [...refs.values()];
}

/** Reference numbers cited by one outline node. */
export function refNumbersFor(node: OutlineNode, refs: Reference[], contexts: Record<string, CitationContext>): number[] {
  const keys = new Set(node.contextIds.flatMap((cid) => (contexts[cid]?.cited ?? []).map((c) => refKey(c.title))));
  return refs.filter((r) => keys.has(r.key)).map((r) => r.n);
}

export function findThread(root: ThreadNode | undefined, id: string | undefined): ThreadNode | undefined {
  if (!root || !id) return undefined;
  if (root.id === id) return root;
  for (const c of root.children) {
    const f = findThread(c, id);
    if (f) return f;
  }
  return undefined;
}
