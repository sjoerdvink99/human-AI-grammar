// The design's model steps. model_1 = graph-level model (translate graphs → vectors, match pattern → graphs).
// model_2 = node-level model (translate nodes → vectors, match pattern nodes → graph nodes).
// Each operation has its own prompt and output schema, built only from the representations in its input state.
import { callModel } from './llm.ts';
import {
  GRAPH_EMBEDDING_DIMS,
  NODE_EMBEDDING_DIMS,
  type Graph,
  type GraphEmbedding,
  type NodeEmbedding,
  type NodeScore,
  type QueryGraph,
} from '../shared/types.ts';

const MODEL_1_SYSTEM =
  'You are model_1, a graph-level encoder and subgraph matcher for collections of small labelled undirected graphs ' +
  '(molecule-like: node labels are atoms C, N, O, S, Cl; edges are bonds). You reason carefully about graph structure. ' +
  'Answer only through the requested JSON structure.';
const MODEL_2_SYSTEM =
  'You are model_2, a node-level encoder and node aligner for small labelled undirected graphs ' +
  '(molecule-like: node labels are atoms C, N, O, S, Cl; edges are bonds). You reason about each node\'s local neighbourhood. ' +
  'Answer only through the requested JSON structure.';

export function graphToText(g: Graph): string {
  return `${g.id} "${g.name}": nodes ${g.nodes.map((n) => `${n.id}:${n.label}`).join(' ')} | edges ${g.edges
    .map(([a, b]) => `${a}-${b}`)
    .join(' ')}`;
}
export function queryToText(q: QueryGraph): string {
  return `nodes ${q.nodes.map((n) => `${n.id}:${n.label}`).join(' ')} | edges ${q.edges.map(([a, b]) => `${a}-${b}`).join(' ')}`;
}
const fmt = (v: number[]) => `[${v.map((x) => x.toFixed(2)).join(',')}]`;
const clamp01 = (x: number) => Math.min(1, Math.max(0, Number(x) || 0));

async function chunked<T, R>(items: T[], size: number, fn: (chunk: T[]) => Promise<R[]>): Promise<R[]> {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return (await Promise.all(chunks.map(fn))).flat();
}

/** P1 [model_1 translate] r1 → r2 */
export async function embedGraphs(r1: Graph[]): Promise<GraphEmbedding[]> {
  const dims = GRAPH_EMBEDDING_DIMS;
  return chunked(r1, 14, async (graphs) => {
    const ids = new Set(graphs.map((g) => g.id));
    const out = await callModel<{ embeddings: { graphId: string; vector: number[] }[] }>({
      role: 'model_1',
      system: MODEL_1_SYSTEM,
      prompt:
        `Encode every graph below as a ${dims.length}-dimensional vector. Dimension meanings, each a value in [0,1]:\n` +
        dims.map((d, i) => `${i}. ${d}`).join('\n') +
        `\nUse a consistent scale across graphs so that structurally similar graphs get similar vectors ` +
        `(size: 0 = 3 nodes, 1 = 15+ nodes).\n\nGraphs:\n${graphs.map(graphToText).join('\n')}\n\n` +
        `Return one entry per graph id (${graphs.length} entries).`,
      schema: {
        type: 'object',
        properties: {
          embeddings: {
            type: 'array',
            items: {
              type: 'object',
              properties: { graphId: { type: 'string' }, vector: { type: 'array', items: { type: 'number' } } },
              required: ['graphId', 'vector'],
            },
          },
        },
        required: ['embeddings'],
      },
      validate: (o) => {
        const got = new Set<string>((o?.embeddings ?? []).map((e: GraphEmbedding) => e.graphId));
        const missing = [...ids].filter((id) => !got.has(id));
        if (missing.length) return `missing graphs ${missing.join(',')}`;
        if (o.embeddings.some((e: GraphEmbedding) => e.vector?.length !== dims.length)) return 'wrong vector length';
        return null;
      },
    });
    return out.embeddings
      .filter((e) => ids.has(e.graphId))
      .map((e) => ({ graphId: e.graphId, vector: e.vector.map(clamp01) }));
  });
}

/** P1 [model_2 translate] r1 → r3 */
export async function embedNodes(r1: Graph[]): Promise<NodeEmbedding[]> {
  const dims = NODE_EMBEDDING_DIMS;
  return chunked(r1, 8, async (graphs) => {
    const expected = new Set(graphs.flatMap((g) => g.nodes.map((n) => `${g.id}/${n.id}`)));
    const out = await callModel<{ embeddings: { graphId: string; nodeId: string; vector: number[] }[] }>({
      role: 'model_2',
      system: MODEL_2_SYSTEM,
      prompt:
        `Encode every node of every graph below as a ${dims.length}-dimensional vector describing its role in its graph. ` +
        `Dimension meanings, each a value in [0,1]:\n` +
        dims.map((d, i) => `${i}. ${d}`).join('\n') +
        `\n(degree: 0 = degree 0, 1 = degree 4+; electronegativity scaled C=0.3, S=0.45, N=0.7, Cl=0.75, O=0.85.)\n\n` +
        `Graphs:\n${graphs.map(graphToText).join('\n')}\n\nReturn one entry per node (${expected.size} entries).`,
      schema: {
        type: 'object',
        properties: {
          embeddings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                graphId: { type: 'string' },
                nodeId: { type: 'string' },
                vector: { type: 'array', items: { type: 'number' } },
              },
              required: ['graphId', 'nodeId', 'vector'],
            },
          },
        },
        required: ['embeddings'],
      },
      validate: (o) => {
        const got = new Set<string>((o?.embeddings ?? []).map((e: NodeEmbedding) => `${e.graphId}/${e.nodeId}`));
        const missing = [...expected].filter((k) => !got.has(k));
        if (missing.length > expected.size * 0.05) return `missing ${missing.length} nodes`;
        return null;
      },
    });
    return out.embeddings
      .filter((e) => expected.has(`${e.graphId}/${e.nodeId}`) && e.vector?.length === dims.length)
      .map((e) => ({ graphId: e.graphId, nodeId: e.nodeId, vector: e.vector.map(clamp01) }));
  });
}

/**
 * P3/P6 [model_1 match] query + candidate graphs + graph embeddings → ids of graphs containing the query.
 * P3: r7 + r1 + r2 → r8.   P6: r19 + r8/r21 + r2 → r20/r22.
 */
export async function matchGraphs(
  query: QueryGraph,
  graphs: Graph[],
  graphEmbeddings: GraphEmbedding[],
): Promise<{ graphId: string; confidence: number }[]> {
  const emb = new Map(graphEmbeddings.map((e) => [e.graphId, e.vector]));
  return chunked(graphs, 16, async (chunk) => {
    const ids = new Set(chunk.map((g) => g.id));
    const out = await callModel<{ matches: { graphId: string; contains: boolean; confidence: number }[] }>({
      role: 'model_1',
      system: MODEL_1_SYSTEM,
      prompt:
        `Query pattern: ${queryToText(query)}\n\n` +
        `For each candidate graph decide whether it CONTAINS the query pattern as a subgraph: there must be an injective ` +
        `mapping of query nodes to graph nodes with equal labels such that every query edge maps to a graph edge ` +
        `(extra graph edges are allowed). Check carefully.\n` +
        `Each candidate also has its graph embedding (dims: ${GRAPH_EMBEDDING_DIMS.join(', ')}) as a hint.\n\n` +
        `Candidates:\n${chunk.map((g) => `${graphToText(g)} | embedding ${fmt(emb.get(g.id) ?? [])}`).join('\n')}\n\n` +
        `Return one entry per candidate (${chunk.length} entries) with contains and a confidence in [0,1].`,
      schema: {
        type: 'object',
        properties: {
          matches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                graphId: { type: 'string' },
                contains: { type: 'boolean' },
                confidence: { type: 'number' },
              },
              required: ['graphId', 'contains', 'confidence'],
            },
          },
        },
        required: ['matches'],
      },
      validate: (o) => {
        const got = new Set((o?.matches ?? []).map((m: { graphId: string }) => m.graphId));
        const missing = [...ids].filter((id) => !got.has(id));
        return missing.length ? `missing verdicts for ${missing.join(',')}` : null;
      },
    });
    return out.matches
      .filter((m) => ids.has(m.graphId) && m.contains)
      .map((m) => ({ graphId: m.graphId, confidence: clamp01(m.confidence) }));
  });
}

/**
 * P3/P7 [model_2 match] query + matched graphs + node embeddings → node correspondence scores.
 * P3: r7 + r8 + r3 → r9.   P7: r19 + r21 + r3 → r23.
 */
export async function matchNodes(
  query: QueryGraph,
  graphs: Graph[],
  nodeEmbeddings: NodeEmbedding[],
): Promise<NodeScore[]> {
  const emb = new Map(nodeEmbeddings.map((e) => [`${e.graphId}/${e.nodeId}`, e.vector]));
  const qText = query.nodes
    .map((n) => {
      const v = n.source ? emb.get(`${n.source.graphId}/${n.source.nodeId}`) : undefined;
      return `${n.id}:${n.label}${v ? ` emb ${fmt(v)}` : ''}`;
    })
    .join('  ');
  return chunked(graphs, 6, async (chunk) => {
    const valid = new Map(chunk.map((g) => [g.id, new Set(g.nodes.map((n) => n.id))]));
    const qIds = new Set(query.nodes.map((n) => n.id));
    const out = await callModel<{ scores: NodeScore[] }>({
      role: 'model_2',
      system: MODEL_2_SYSTEM,
      prompt:
        `Query pattern nodes (with node embeddings where known; dims: ${NODE_EMBEDDING_DIMS.join(', ')}):\n${qText}\n` +
        `Query edges: ${query.edges.map(([a, b]) => `${a}-${b}`).join(' ')}\n\n` +
        `For each target graph, find which graph nodes correspond to each query node so that labels agree and query ` +
        `edges are preserved. For every query node give up to 3 candidate target nodes with a score in [0,1] ` +
        `(1 = certain correspondence).\n\nTarget graphs (node embeddings in brackets):\n` +
        chunk
          .map(
            (g) =>
              `${g.id}: nodes ${g.nodes
                .map((n) => `${n.id}:${n.label}${emb.has(`${g.id}/${n.id}`) ? fmt(emb.get(`${g.id}/${n.id}`)!) : ''}`)
                .join(' ')} | edges ${g.edges.map(([a, b]) => `${a}-${b}`).join(' ')}`,
          )
          .join('\n'),
      schema: {
        type: 'object',
        properties: {
          scores: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                graphId: { type: 'string' },
                queryNode: { type: 'string' },
                targetNode: { type: 'string' },
                score: { type: 'number' },
              },
              required: ['graphId', 'queryNode', 'targetNode', 'score'],
            },
          },
        },
        required: ['scores'],
      },
      validate: (o) => {
        const rows: NodeScore[] = o?.scores ?? [];
        const covered = new Set(rows.map((r) => r.graphId));
        const missing = [...valid.keys()].filter((g) => !covered.has(g));
        return missing.length ? `no scores for ${missing.join(',')}` : null;
      },
    });
    // enforce: only real graph ids, real query nodes, real target nodes
    return out.scores
      .filter((r) => valid.get(r.graphId)?.has(r.targetNode) && qIds.has(r.queryNode))
      .map((r) => ({ ...r, score: clamp01(r.score) }));
  });
}
