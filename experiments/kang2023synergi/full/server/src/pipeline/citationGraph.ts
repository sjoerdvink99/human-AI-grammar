/** tool_1 execute: seed_references -> citation_graph (two hops around the seeds). */
import type { Work } from '../types.js';
import { getCiters, getWorks } from '../scholar.js';

export interface CitationGraph {
  nodes: Map<string, Work>;
  edges: [string, string][]; // [citing, cited]
  seeds: Set<string>;
  hop: Map<string, number>;
}

export const GRAPH_LIMITS = { citersPerSeed: 40, refsPerSeed: 40, hop2Expand: 12, citersPerHop2: 15 };

export async function buildCitationGraph(seeds: Work[], log: (m: string) => void): Promise<CitationGraph> {
  const nodes = new Map<string, Work>();
  const edgeSet = new Set<string>();
  const hop = new Map<string, number>();
  const add = (w: Work, h: number) => {
    if (!nodes.has(w.id)) nodes.set(w.id, w);
    if (!hop.has(w.id) || hop.get(w.id)! > h) hop.set(w.id, h);
  };
  const edge = (a: string, b: string) => a !== b && edgeSet.add(`${a}>${b}`);
  seeds.forEach((s) => add(s, 0));

  // hop 1: citers and references of each seed
  const hop1: Work[] = [];
  for (const s of seeds) {
    const citers = await getCiters(s.id, GRAPH_LIMITS.citersPerSeed).catch(() => []);
    for (const c of citers) {
      add(c, 1);
      edge(c.id, s.id);
      hop1.push(c);
    }
    const refs = await getWorks((s.referencedWorks || []).slice(0, GRAPH_LIMITS.refsPerSeed)).catch(() => []);
    for (const r of refs) {
      add(r, 1);
      edge(s.id, r.id);
    }
  }
  log(`hop 1: ${nodes.size} papers`);

  // hop 2: citers of the most connected / most cited hop-1 citing papers
  const seen = new Set<string>();
  const expand = hop1
    .filter((w) => !seen.has(w.id) && seen.add(w.id))
    .sort((a, b) => (b.citedByCount || 0) - (a.citedByCount || 0))
    .slice(0, GRAPH_LIMITS.hop2Expand);
  for (const w of expand) {
    const citers = await getCiters(w.id, GRAPH_LIMITS.citersPerHop2).catch(() => []);
    for (const c of citers) {
      add(c, 2);
      edge(c.id, w.id);
    }
  }
  // add edges implied by reference lists among known nodes
  for (const w of nodes.values()) for (const r of w.referencedWorks || []) if (nodes.has(r)) edge(w.id, r);
  log(`hop 2: ${nodes.size} papers, ${edgeSet.size} citation links`);

  return {
    nodes,
    edges: [...edgeSet].map((e) => e.split('>') as [string, string]),
    seeds: new Set(seeds.map((s) => s.id)),
    hop,
  };
}
