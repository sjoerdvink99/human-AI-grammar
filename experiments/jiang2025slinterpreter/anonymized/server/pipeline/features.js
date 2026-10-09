// process 1, step 4 — [tool_1 compose]
//   (r5_1 graph) + (r6_1 numeric)* + (r7_1 numeric)*  ->  (r5_1 graph) + (r8_1 numeric)*
//
// Assembles one feature vector per node of r5_1 by placing the code descriptors (r6_1) in the
// library block, the semantic ratings (r7_1) in the task block, and a node-type one-hot in
// front. Nodes with neither (capabilities, languages, runtimes) keep zeros in those blocks and
// are told apart by their type one-hot and, later, by propagation over the graph.

import { CODE_FEATURES } from './extract.js';
import { SEMANTIC_AXES } from './translate.js';

export const NODE_TYPES = ['library', 'task', 'capability', 'language', 'runtime'];

export function featureNames() {
  return [
    ...NODE_TYPES.map((type) => `type:${type}`),
    ...CODE_FEATURES.map((name) => `code:${name}`),
    ...SEMANTIC_AXES.map((name) => `task:${name}`),
    'degree',
  ];
}

export const FEATURE_DIM = featureNames().length;

export function composeFeatures(graph, codeVectors, taskVectors) {
  const code = new Map(codeVectors.map((entry) => [entry.id, entry.vector]));
  const semantic = new Map(taskVectors.map((entry) => [entry.id, entry.vector]));

  const degree = new Map();
  for (const link of graph.links) {
    degree.set(link.source, (degree.get(link.source) ?? 0) + 1);
    degree.set(link.target, (degree.get(link.target) ?? 0) + 1);
  }
  const maxDegree = Math.max(1, ...degree.values());

  return graph.nodes.map((node) => {
    const vector = new Float64Array(FEATURE_DIM);
    const typeIndex = NODE_TYPES.indexOf(node.type);
    if (typeIndex >= 0) vector[typeIndex] = 1;
    const codeVector = code.get(node.id);
    if (codeVector) {
      for (let i = 0; i < codeVector.length; i += 1) {
        vector[NODE_TYPES.length + i] = codeVector[i];
      }
    }
    const semanticVector = semantic.get(node.id);
    if (semanticVector) {
      for (let i = 0; i < semanticVector.length; i += 1) {
        vector[NODE_TYPES.length + CODE_FEATURES.length + i] = semanticVector[i];
      }
    }
    vector[FEATURE_DIM - 1] = (degree.get(node.id) ?? 0) / maxDegree;
    return { id: node.id, type: node.type, vector: Array.from(vector) };
  });
}
