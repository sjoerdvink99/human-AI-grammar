import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { inputOf, outputOf, type Graph } from '../pipeline';
import { useStore } from '../store';

/** Graph snapshot ignoring position-only changes is not possible cheaply; recompute on node/edge change. */
export function useGraph(): Graph {
  return useStore(useShallow((s) => ({ nodes: s.nodes, edges: s.edges, corpus: s.corpus })));
}

export function useIO(id: string) {
  const g = useGraph();
  const input = useMemo(() => inputOf(g, id), [g, id]);
  const output = useMemo(() => outputOf(g, id), [g, id]);
  return { g, input, output };
}
