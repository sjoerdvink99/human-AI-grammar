import type { Cell, CellFeatures, CellRelevance, RelevanceEdge } from '../../shared/types';

// [tool match]: notebook_1 + cell_features_1* -> cell_relevance_1
// Two cells are related when one uses an identifier the other (most recently, earlier in the notebook) defined.
export function computeCellRelevance(cells: Cell[], features: CellFeatures[]): CellRelevance {
  const nodes = cells.map((c, index) => ({ cellId: c.id, index, type: c.type }));
  const edgeMap = new Map<string, RelevanceEdge>();
  const lastDef = new Map<string, string>(); // identifier -> cellId

  features.forEach((f) => {
    for (const name of f.used) {
      const src = lastDef.get(name);
      if (!src || src === f.cellId) continue;
      const key = `${src}->${f.cellId}`;
      const e = edgeMap.get(key) ?? { source: src, target: f.cellId, identifiers: [], weight: 0, kind: 'dataflow' as const };
      if (!e.identifiers.includes(name)) e.identifiers.push(name);
      e.weight = e.identifiers.length;
      edgeMap.set(key, e);
    }
    for (const name of f.defined) lastDef.set(name, f.cellId);
  });

  // markdown cells describe the code cell that follows them
  cells.forEach((c, i) => {
    if (c.type !== 'markdown') return;
    const next = cells.slice(i + 1).find((x) => x.type === 'code');
    if (!next) return;
    edgeMap.set(`${c.id}->${next.id}`, { source: c.id, target: next.id, identifiers: [], weight: 1, kind: 'describes' });
  });

  return { nodes, edges: [...edgeMap.values()] };
}
