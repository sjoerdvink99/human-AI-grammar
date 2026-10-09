// process 1, step 1 — [tool_1 compose]
//   (r1_1 graph) + (r2_1 graph) + (r3_1 formal)* + (r4_1 language)*  ->  (r5_1 graph) + r3_1* + r4_1*
//
// Merges the capability graph and the usage graph into one typed graph r5_1. A fixed
// fraction of the `serves` edges is held out of r5_1 so that [tool_1 evaluate] has
// something honest to measure; the held-out edges travel with the graph as `heldOut`.

const HOLDOUT_FRACTION = 0.25;

/** Deterministic 32-bit hash, so the same input always yields the same split. */
function hash(string) {
  let h = 2166136261;
  for (let i = 0; i < string.length; i += 1) {
    h ^= string.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function compose(capabilityGraph, usageGraph) {
  const nodes = new Map();
  const addNode = (node) => {
    const existing = nodes.get(node.id);
    if (existing) {
      Object.assign(existing, { ...node, ...existing });
      if (node.category) existing.category = node.category;
      return;
    }
    nodes.set(node.id, { ...node });
  };
  for (const node of capabilityGraph.nodes) addNode(node);
  for (const node of usageGraph.nodes) addNode(node);

  const links = [];
  const seen = new Set();
  const addLink = (link) => {
    const key = `${link.source}|${link.relation}|${link.target}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ ...link });
  };
  for (const link of capabilityGraph.links) addLink(link);

  const heldOut = [];
  for (const link of usageGraph.links) {
    if (link.relation !== 'serves') {
      addLink(link);
      continue;
    }
    if (hash(`${link.source}->${link.target}`) < HOLDOUT_FRACTION) {
      heldOut.push({ source: link.source, target: link.target, relation: 'serves' });
    } else {
      addLink(link);
    }
  }

  return {
    nodes: [...nodes.values()],
    links,
    heldOut,
    round: 1,
    edits: [],
  };
}

export function graphSummary(graph) {
  const byType = {};
  for (const node of graph.nodes) byType[node.type] = (byType[node.type] ?? 0) + 1;
  const byRelation = {};
  for (const link of graph.links) byRelation[link.relation] = (byRelation[link.relation] ?? 0) + 1;
  return {
    nodes: graph.nodes.length,
    links: graph.links.length,
    heldOut: graph.heldOut.length,
    byType,
    byRelation,
  };
}
