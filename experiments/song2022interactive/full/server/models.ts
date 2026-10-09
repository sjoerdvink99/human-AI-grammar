// [model_1 …] and [model_2 …] steps. Each operation has one prompt built only from
// the representations in the state that precedes it in design.json.
import { callModel, chunk, pool } from './model';
import { graphToText } from '../shared/tools';
import {
  ALIGNMENT_FEATURES,
  MATCH_FEATURES,
  type AlignmentEmbeddings,
  type AlignmentScore,
  type Graph,
  type Match,
  type MatchEmbeddings,
} from '../shared/types';

const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 4);

// model_1: subgraph matching role
const MODEL_1_SYSTEM = `You are model_1, a subgraph-matching model for a graph database of small molecule-like graphs.
Nodes carry an element label (C, N, O, S, Cl); edges are undirected bonds.
You compute order-respecting neighbourhood embeddings: if graph A is a subgraph of graph B, every dimension of A's embedding must be <= the same dimension of B's embedding.
Count carefully and exactly. Answer only with the requested JSON.`;

// model_2: node alignment role
const MODEL_2_SYSTEM = `You are model_2, a node-alignment model with cross-graph attention.
Given a query pattern graph and a target graph, you score how likely each query node corresponds to each target node,
attending to element labels, degrees, ring membership and neighbourhood structure so that query edges map to target edges.
Answer only with the requested JSON.`;

const featureDoc = (names: readonly string[]) => names.map((n, i) => `${i}. ${n}`).join('\n');

function validVector(v: unknown, len: number): v is number[] {
  return Array.isArray(v) && v.length === len && v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0);
}

// ---------------------------------------------------------------- process 1
/** [model_1 translate] graph_database -> match_embeddings */
export async function model1Translate(db: Graph[], onProgress: (p: number) => void): Promise<MatchEmbeddings> {
  const out: MatchEmbeddings = {};
  const batches = chunk(db, 8);
  let done = 0;
  const run = async (batch: Graph[]) => {
    const res = await callModel<{ embeddings: { graphId: string; vector: number[] }[] }>({
      system: MODEL_1_SYSTEM,
      prompt: `Compute a match embedding for each graph below. The embedding has ${MATCH_FEATURES.length} dimensions:
${featureDoc(MATCH_FEATURES)}
(edges_X_Y counts edges between an X node and a Y node; edges_other counts every other edge; rings = number of independent cycles = edges - nodes + 1; branch_nodes = nodes of degree >= 3.)

Graphs:
${batch.map(graphToText).join('\n')}`,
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
    });
    for (const e of res.embeddings ?? []) {
      if (batch.some((g) => g.id === e.graphId) && validVector(e.vector, MATCH_FEATURES.length)) out[e.graphId] = e.vector;
    }
    onProgress(++done / batches.length);
  };
  await pool(batches, CONCURRENCY, run);
  // validation: retry graphs whose embedding is missing or malformed, once
  const missing = db.filter((g) => !out[g.id]);
  if (missing.length) await pool(chunk(missing, 4), CONCURRENCY, run);
  const still = db.filter((g) => !out[g.id]);
  if (still.length) throw new Error(`model_1 produced no valid embedding for ${still.map((g) => g.id).join(', ')}`);
  return out;
}

/** [model_2 translate] graph_database -> alignment_embeddings */
export async function model2Translate(db: Graph[], onProgress: (p: number) => void): Promise<AlignmentEmbeddings> {
  const out: AlignmentEmbeddings = {};
  const batches = chunk(db, 5);
  let done = 0;
  const run = async (batch: Graph[]) => {
    const res = await callModel<{ graphs: { graphId: string; nodes: { nodeId: string; vector: number[] }[] }[] }>({
      system: MODEL_2_SYSTEM,
      prompt: `Compute a node alignment embedding for every node of every graph below. Each node embedding has ${ALIGNMENT_FEATURES.length} dimensions:
${featureDoc(ALIGNMENT_FEATURES)}
(in_ring is 1 if the node lies on a cycle else 0; nbr_X counts neighbours labelled X; two_hop_size counts distinct nodes within distance 2, excluding the node itself.)

Graphs:
${batch.map(graphToText).join('\n')}`,
      schema: {
        type: 'object',
        properties: {
          graphs: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                graphId: { type: 'string' },
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { nodeId: { type: 'string' }, vector: { type: 'array', items: { type: 'number' } } },
                    required: ['nodeId', 'vector'],
                  },
                },
              },
              required: ['graphId', 'nodes'],
            },
          },
        },
        required: ['graphs'],
      },
    });
    for (const g of res.graphs ?? []) {
      const src = batch.find((b) => b.id === g.graphId);
      if (!src) continue;
      const map: Record<string, number[]> = {};
      for (const n of g.nodes ?? [])
        if (src.nodes.some((x) => x.id === n.nodeId) && validVector(n.vector, ALIGNMENT_FEATURES.length)) map[n.nodeId] = n.vector;
      if (src.nodes.every((n) => map[n.id])) out[g.graphId] = map;
    }
    onProgress(++done / batches.length);
  };
  await pool(batches, CONCURRENCY, run);
  const missing = db.filter((g) => !out[g.id]);
  if (missing.length) await pool(chunk(missing, 2), CONCURRENCY, run);
  const still = db.filter((g) => !out[g.id]);
  if (still.length) throw new Error(`model_2 produced no valid embeddings for ${still.map((g) => g.id).join(', ')}`);
  return out;
}

// ---------------------------------------------------------------- process 3 / 6
function labelCounts(g: Graph) {
  const m = new Map<string, number>();
  for (const n of g.nodes) m.set(n.label, (m.get(n.label) ?? 0) + 1);
  return m;
}
/** Necessary condition for containment; used to validate model_1's predictions. */
export function canContain(target: Graph, query: Graph): boolean {
  if (target.nodes.length < query.nodes.length || target.edges.length < query.edges.length) return false;
  const t = labelCounts(target);
  for (const [l, c] of labelCounts(query)) if ((t.get(l) ?? 0) < c) return false;
  return true;
}

/** [model_1 match] query_graph + graph_database + match_embeddings -> matching_graphs */
export async function model1Match(
  query: Graph,
  candidates: Graph[],
  emb: MatchEmbeddings,
): Promise<Match[]> {
  const batches = chunk(candidates, 10);
  const results = await pool(batches, CONCURRENCY, async (batch) => {
    const res = await callModel<{
      query_embedding: number[];
      results: { graphId: string; contains: boolean; confidence: number; rationale: string }[];
    }>({
      system: MODEL_1_SYSTEM,
      prompt: `Query pattern (a connected subgraph with node labels):
${graphToText(query)}

Embedding dimensions:
${featureDoc(MATCH_FEATURES)}

First embed the query in the same space. Then, for each database graph below, predict whether it contains the query pattern as a subgraph
(an injective mapping of query nodes to graph nodes that preserves labels and maps every query edge to a graph edge).
Use the order-embedding property as a filter (a graph whose embedding is smaller than the query's in any dimension cannot contain it), then verify on the graph itself.
Give confidence in [0,1] and a one-sentence rationale.

Database graphs with their precomputed match embeddings:
${batch.map((g) => `${graphToText(g)}\n  embedding: [${(emb[g.id] ?? []).join(', ')}]`).join('\n')}`,
      schema: {
        type: 'object',
        properties: {
          query_embedding: { type: 'array', items: { type: 'number' } },
          results: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                graphId: { type: 'string' },
                contains: { type: 'boolean' },
                confidence: { type: 'number' },
                rationale: { type: 'string' },
              },
              required: ['graphId', 'contains', 'confidence', 'rationale'],
            },
          },
        },
        required: ['query_embedding', 'results'],
      },
    });
    const byId = new Map(batch.map((g) => [g.id, g]));
    return (res.results ?? [])
      .filter((r) => r.contains && byId.has(r.graphId) && canContain(byId.get(r.graphId)!, query))
      .map((r) => ({ graphId: r.graphId, confidence: Math.max(0, Math.min(1, r.confidence)), rationale: r.rationale }));
  });
  const seen = new Set<string>();
  return results
    .flat()
    .filter((m) => (seen.has(m.graphId) ? false : (seen.add(m.graphId), true)))
    .sort((a, b) => b.confidence - a.confidence);
}

// ---------------------------------------------------------------- process 3 / 7
function sourceIdOf(query: Graph): string | undefined {
  return query.id.match(/query\((\w+)\)/)?.[1];
}

/** [model_2 match] query_graph + matching_graphs + alignment_embeddings -> alignment_scores */
export async function model2Match(
  pairs: { query: Graph; target: Graph }[],
  emb: AlignmentEmbeddings,
): Promise<AlignmentScore[]> {
  // group targets by query so one prompt aligns one query against several targets
  const groups = new Map<string, { query: Graph; targets: Graph[] }>();
  for (const p of pairs) {
    if (!groups.has(p.query.id)) groups.set(p.query.id, { query: p.query, targets: [] });
    groups.get(p.query.id)!.targets.push(p.target);
  }
  const jobs = [...groups.values()].flatMap((g) => chunk(g.targets, 4).map((targets) => ({ query: g.query, targets })));
  const nodeEmb = (graphId: string | undefined, g: Graph) =>
    g.nodes.map((n) => `${n.id}:${n.label} [${(graphId && emb[graphId]?.[n.id]) || []}]`).join(' ');

  const results = await pool(jobs, CONCURRENCY, async ({ query, targets }) => {
    const res = await callModel<{
      alignments: { graphId: string; scores: { queryNode: string; candidates: { targetNode: string; score: number }[] }[] }[];
    }>({
      system: MODEL_2_SYSTEM,
      prompt: `Node embedding dimensions: ${ALIGNMENT_FEATURES.join(', ')}

Query pattern:
${graphToText(query)}
  node embeddings (from the source graph): ${nodeEmb(sourceIdOf(query), query)}

Target graphs:
${targets.map((t) => `${graphToText(t)}\n  node embeddings: ${nodeEmb(t.id, t)}`).join('\n')}

For each target graph and each query node, list up to 3 candidate target nodes with correspondence scores in [0,1]
(higher = more likely the same position in the pattern). Prefer candidates that keep query edges mapped to target edges.`,
      schema: {
        type: 'object',
        properties: {
          alignments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                graphId: { type: 'string' },
                scores: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      queryNode: { type: 'string' },
                      candidates: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: { targetNode: { type: 'string' }, score: { type: 'number' } },
                          required: ['targetNode', 'score'],
                        },
                      },
                    },
                    required: ['queryNode', 'candidates'],
                  },
                },
              },
              required: ['graphId', 'scores'],
            },
          },
        },
        required: ['alignments'],
      },
    });
    const rows: AlignmentScore[] = [];
    const qIds = new Set(query.nodes.map((n) => n.id));
    for (const a of res.alignments ?? []) {
      const t = targets.find((x) => x.id === a.graphId);
      if (!t) continue;
      const tIds = new Set(t.nodes.map((n) => n.id));
      for (const s of a.scores ?? [])
        if (qIds.has(s.queryNode))
          for (const c of s.candidates ?? [])
            if (tIds.has(c.targetNode))
              rows.push({ graphId: t.id, queryNode: s.queryNode, targetNode: c.targetNode, score: Math.max(0, Math.min(1, c.score)) });
    }
    return rows;
  });
  return results.flat();
}
