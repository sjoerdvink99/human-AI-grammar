/**
 * tool_5 compose: thread_hierarchy_1 + thread_labels -> thread_hierarchy_2.
 * Attaches labels, merges sibling threads that are near-duplicates (centroid similarity),
 * and orders contexts within each thread by centrality.
 */
import type { ThreadNode } from '../types.js';
import { cosine } from '../model/embeddings.js';
import { centroidOf } from './filterCluster.js';

export const MERGE_THRESHOLD = 0.9;

export function assembleThreads(root: ThreadNode, labels: Map<string, string>, embById: Map<string, number[]>): ThreadNode {
  const visit = (n: ThreadNode): ThreadNode => {
    let children = n.children.map(visit);
    // thread merging among siblings
    const merged: ThreadNode[] = [];
    for (const c of children) {
      const cc = centroidOf(c.contextIds, embById);
      const twin = merged.find((m) => cosine(centroidOf(m.contextIds, embById), cc) > MERGE_THRESHOLD);
      if (twin) {
        twin.contextIds.push(...c.contextIds);
        twin.children.push(...c.children);
      } else merged.push({ ...c });
    }
    children = merged;
    const centroid = centroidOf(n.contextIds, embById);
    const contextIds = [...n.contextIds].sort(
      (a, b) => cosine(embById.get(b)!, centroid) - cosine(embById.get(a)!, centroid),
    );
    return { ...n, label: n.level === 0 ? 'Research threads' : labels.get(n.id), children, contextIds };
  };
  const out = visit(root);
  out.children.sort((a, b) => b.contextIds.length - a.contextIds.length);
  return out;
}
