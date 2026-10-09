// process 8: [tool_1 compose] category_flow from category_memberships along a chain of categorizers.
import { inputOf, type Graph } from './pipeline';
import type { CategorizerResult } from './types';

export interface FlowNode { key: string; stage: number; name: string; docs: string[] }
export interface FlowLink { key: string; source: string; target: string; docs: string[] }
export interface CategoryFlow { stages: { id: string; label: string; question: string }[]; nodes: FlowNode[]; links: FlowLink[] }

export const NOT_INCLUDED = 'not passed on';

/** Categorizers on the directed path from start to end (inclusive), or null when unreachable. */
export function categorizerPath(g: Graph, startId: string, endId: string): string[] | null {
  const walk = (cur: string, path: string[]): string[] | null => {
    const p = [...path, cur];
    if (cur === endId) return p;
    for (const e of g.edges.filter((x) => x.source === cur)) {
      if (p.includes(e.target)) continue;
      const r = walk(e.target, p);
      if (r) return r;
    }
    return null;
  };
  const p = walk(startId, []);
  return p ? p.filter((id) => g.nodes.find((n) => n.id === id)?.type === 'categorizer') : null;
}

export function composeFlow(g: Graph, startId: string, endId: string): CategoryFlow | { error: string } {
  const path = categorizerPath(g, startId, endId);
  if (!path) return { error: 'The ending categorizer is not downstream of the starting categorizer.' };
  const results = path.map((id) => g.nodes.find((n) => n.id === id)!.data.result as CategorizerResult | undefined);
  if (results.some((r) => !r)) return { error: 'Run every categorizer on the path first.' };
  const stages = path.map((id, i) => ({ id, label: `C${i + 1}`, question: results[i]!.question }));
  const inputs = path.map((id) => new Set(inputOf(g, id)?.ids ?? []));
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  const first = results[0]!;
  for (const doc of Object.keys(first.memberships).filter((d) => inputs[0].has(d))) {
    let prev: string | null = null;
    for (let s = 0; s < path.length; s++) {
      const r = results[s]!;
      const c = inputs[s].has(doc) ? r.memberships[doc] : undefined;
      const name = c === undefined ? NOT_INCLUDED : r.names[c];
      const key = `${s}|${name}`;
      if (!nodes.has(key)) nodes.set(key, { key, stage: s, name, docs: [] });
      nodes.get(key)!.docs.push(doc);
      if (prev) {
        const lk = `${prev}->${key}`;
        if (!links.has(lk)) links.set(lk, { key: lk, source: prev, target: key, docs: [] });
        links.get(lk)!.docs.push(doc);
      }
      if (name === NOT_INCLUDED) break; // documents that leave the chain end here
      prev = key;
    }
  }
  return { stages, nodes: [...nodes.values()], links: [...links.values()] };
}
