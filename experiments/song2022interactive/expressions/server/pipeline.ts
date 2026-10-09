import { callModel } from './llm';
import { assignCorrespondences } from '../shared/hungarian';
import { composeMatches, perturbQuery } from '../shared/perturb';
import {
  ALIGNMENT_EMBEDDING_AXES,
  MATCH_EMBEDDING_AXES,
  type AlignmentEmbedding,
  type AlignmentScore,
  type ApproximateMode,
  type Graph,
  type Match,
  type MatchEmbedding,
  type QueryGraph,
} from '../shared/types';

// ---------- helpers ----------

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

const clamp01 = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

function serializeGraph(g: { nodes: Graph['nodes']; edges: Graph['edges'] }, id: string): string {
  const nodes = g.nodes.map((n) => `${n.id}:${n.label}(${n.area})`).join(' ');
  const edges = g.edges.map(([a, b]) => `${a}-${b}`).join(' ');
  return `graph ${id}\n  nodes: ${nodes}\n  edges: ${edges || '(none)'}`;
}

const fmtVec = (v: number[]) => `[${v.map((x) => x.toFixed(2)).join(',')}]`;

const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 4);

// ---------- Process 1 ----------

/** [model_1 translate]: (graph_database_1)* -> (match_embeddings_1: artifact numeric)* */
export async function model1Translate(graphs: Graph[]): Promise<MatchEmbedding[]> {
  const batches = chunk(graphs, 10);
  const results = await mapLimit(batches, CONCURRENCY, async (batch) => {
    const prompt = `You are model_1, a graph embedding model for a subgraph-matching system.
Each graph below is a scene graph of an image: nodes are image regions "id:label(area fraction)", edges link regions that touch.
For EVERY graph, output a ${MATCH_EMBEDDING_AXES.length}-dimensional embedding with values in [0,1], one value per axis, in this exact order:
${MATCH_EMBEDDING_AXES.map((a, i) => `${i}. ${a}`).join('\n')}
"structural_complexity" reflects how many distinct regions there are; "connectivity" reflects edge density. Graphs that contain similar substructures should get similar vectors.

${batch.map((g) => serializeGraph(g, g.id)).join('\n')}

Respond with JSON only, no prose: {"embeddings":[{"graphId":"<id>","vector":[...]}]}`;
    const out = (await callModel('model_1 translate', prompt)) as { embeddings?: { graphId: string; vector: number[] }[] };
    const byId = new Map((out.embeddings ?? []).map((e) => [e.graphId, e.vector]));
    return batch.map((g) => {
      const v = byId.get(g.id);
      if (!Array.isArray(v) || v.length !== MATCH_EMBEDDING_AXES.length) throw new Error(`model_1 translate: missing or malformed embedding for ${g.id}`);
      return { graphId: g.id, vector: v.map(clamp01) };
    });
  });
  return results.flat();
}

/** [model_2 translate]: (graph_database_1)* -> (alignment_embeddings_1: artifact numeric)*, one vector per node */
export async function model2Translate(graphs: Graph[]): Promise<AlignmentEmbedding[]> {
  const batches = chunk(graphs, 8);
  const results = await mapLimit(batches, CONCURRENCY, async (batch) => {
    const prompt = `You are model_2, a node embedding model used to align nodes between graphs.
Each graph below is a scene graph of an image: nodes are image regions "id:label(area fraction)", edges link regions that touch.
For EVERY node of EVERY graph, output an ${ALIGNMENT_EMBEDDING_AXES.length}-dimensional embedding with values in [0,1], one value per axis, in this order:
${ALIGNMENT_EMBEDDING_AXES.map((a, i) => `${i}. ${a}`).join('\n')}
"centrality" reflects how connected the node is within its graph; "relative_size" reflects its area relative to the other regions.

${batch.map((g) => serializeGraph(g, g.id)).join('\n')}

Respond with JSON only, no prose. For each graph list the vectors in node-id order (node 0 first):
{"graphs":[{"graphId":"<id>","nodes":[[...],[...]]}]}`;
    const out = (await callModel('model_2 translate', prompt)) as { graphs?: { graphId: string; nodes: number[][] }[] };
    const byId = new Map((out.graphs ?? []).map((g) => [g.graphId, g.nodes]));
    return batch.flatMap((g) => {
      const vs = byId.get(g.id);
      if (!Array.isArray(vs) || vs.length !== g.nodes.length) throw new Error(`model_2 translate: expected ${g.nodes.length} node vectors for ${g.id}`);
      return g.nodes.map((n, i) => {
        const v = vs[i];
        if (!Array.isArray(v) || v.length !== ALIGNMENT_EMBEDDING_AXES.length) throw new Error(`model_2 translate: malformed vector for ${g.id} node ${n.id}`);
        return { graphId: g.id, nodeId: n.id, vector: v.map(clamp01) };
      });
    });
  });
  return results.flat();
}

// ---------- Process 3 / 6 ----------

function describeQuery(q: QueryGraph): string {
  return serializeGraph(q, 'QUERY');
}

/**
 * [model_1 match]: query + (graph_database_1)* + (match_embeddings_1)* -> (matching_graphs_1)*
 * The model decides, per candidate graph, whether it contains the query as a subgraph.
 */
export async function model1Match(query: QueryGraph, candidates: Graph[], embeddings: MatchEmbedding[]): Promise<Match[]> {
  const embById = new Map(embeddings.map((e) => [e.graphId, e.vector]));
  const batches = chunk(candidates, 20);
  const results = await mapLimit(batches, CONCURRENCY, async (batch) => {
    const prompt = `You are model_1, a subgraph-matching model. Decide which candidate graphs contain the QUERY graph as a subgraph.
Graphs are scene graphs of images: nodes are regions "id:label(area)", edges link touching regions.
A candidate MATCHES if there is a one-to-one mapping from every query node to a distinct candidate node with the same label (query label "*" matches any label) such that every query edge maps to an edge of the candidate. Extra candidate nodes and edges are allowed. Areas do not need to agree.
Each candidate also has a precomputed embedding over the axes [${MATCH_EMBEDDING_AXES.join(', ')}]; use it only as supporting evidence, the structural rule decides.

${describeQuery(query)}

Candidates:
${batch.map((g) => `${serializeGraph(g, g.id)}\n  embedding: ${fmtVec(embById.get(g.id) ?? [])}`).join('\n')}

Respond with JSON only, no prose: {"matches":[{"graphId":"<id>","confidence":<0..1>}]} listing ONLY the candidates that match (empty list if none).`;
    const out = (await callModel('model_1 match', prompt)) as { matches?: { graphId: string; confidence: number }[] };
    const valid = new Set(batch.map((g) => g.id));
    return (out.matches ?? []).filter((m) => valid.has(m.graphId)).map((m) => ({ graphId: m.graphId, confidence: clamp01(m.confidence ?? 0.5) }));
  });
  const seen = new Set<string>();
  return results.flat().filter((m) => !seen.has(m.graphId) && seen.add(m.graphId)).sort((a, b) => b.confidence - a.confidence);
}

/**
 * [model_2 match]: query + (matching_graphs_1)* + (alignment_embeddings_1)* -> (alignment_scores_1: artifact tabular)
 * The model scores how well each query node aligns with each node of each matching graph.
 */
export async function model2Match(query: QueryGraph, matches: Graph[], alignEmb: AlignmentEmbedding[]): Promise<AlignmentScore[]> {
  const embKey = (g: string, n: number) => `${g}#${n}`;
  const emb = new Map(alignEmb.map((e) => [embKey(e.graphId, e.nodeId), e.vector]));
  const withEmb = (g: { nodes: Graph['nodes']; edges: Graph['edges'] }, id: string, embGraphId: string) =>
    `${serializeGraph(g, id)}\n  node embeddings: ${g.nodes.map((n) => `${n.id}:${fmtVec(emb.get(embKey(embGraphId, n.id)) ?? [])}`).join(' ')}`;
  const batches = chunk(matches, 8);
  const results = await mapLimit(batches, CONCURRENCY, async (batch) => {
    const prompt = `You are model_2, a node-alignment model. For each target graph, score how well each QUERY node corresponds to each target node.
Graphs are scene graphs: nodes are regions "id:label(area)", edges link touching regions. Each node has an embedding over [${ALIGNMENT_EMBEDDING_AXES.join(', ')}].
A good correspondence has the same label (query label "*" matches any label) and a neighbourhood that preserves the query's edges. Score in [0,1]. For each query node list its plausible target nodes (at most 4), best first; omit implausible pairs.

${withEmb(query, 'QUERY', query.sourceGraphId)}

Targets:
${batch.map((g) => withEmb(g, g.id, g.id)).join('\n')}

Respond with JSON only, no prose: {"alignments":[{"graphId":"<id>","pairs":[[queryNodeId,targetNodeId,score], ...]}]}`;
    const out = (await callModel('model_2 match', prompt)) as { alignments?: { graphId: string; pairs: [number, number, number][] }[] };
    const qIds = new Set(query.nodes.map((n) => n.id));
    const rows: AlignmentScore[] = [];
    for (const a of out.alignments ?? []) {
      const g = batch.find((x) => x.id === a.graphId);
      if (!g || !Array.isArray(a.pairs)) continue;
      const tIds = new Set(g.nodes.map((n) => n.id));
      for (const p of a.pairs) {
        if (!Array.isArray(p) || !qIds.has(p[0]) || !tIds.has(p[1])) continue;
        rows.push({ graphId: g.id, queryNode: p[0], targetNode: p[1], score: clamp01(p[2]) });
      }
    }
    return rows;
  });
  return results.flat();
}

/** model_2 match followed by [tool assign] */
export async function alignAndAssign(query: QueryGraph, matches: Match[], db: Map<string, Graph>, alignEmb: AlignmentEmbedding[]) {
  const graphs = matches.map((m) => db.get(m.graphId)).filter((g): g is Graph => !!g);
  const alignmentScores = graphs.length ? await model2Match(query, graphs, alignEmb) : [];
  const correspondences = assignCorrespondences(
    alignmentScores,
    query.nodes.map((n) => n.id),
    new Map(graphs.map((g) => [g.id, g.nodes.map((n) => n.id)])),
  );
  return { alignmentScores, correspondences };
}

// ---------- Process 6 ----------

export const APPROX_MAX_ROUNDS = 3;
export const APPROX_TARGET_NEW = 8;

/**
 * Process 6: [tool modify] -> [model_1 match] -> [tool compose], looping on the perturbed query.
 * Relaxations are cumulative (perturbed_query_2 is derived from perturbed_query_1, …); every version is kept.
 * The loop stops after APPROX_MAX_ROUNDS, once APPROX_TARGET_NEW new matches are found, or when the
 * query cannot be relaxed further.
 */
export async function approximateSearch(
  query: QueryGraph,
  matching: Match[],
  mode: ApproximateMode,
  db: Graph[],
  matchEmb: MatchEmbedding[],
  onProgress?: (msg: string) => void,
) {
  let current = query;
  let approximate: Match[] = matching.map((m) => ({ ...m, round: 0 }));
  const perturbedQueries: QueryGraph[] = [];
  const rounds: { query: QueryGraph; newMatches: Match[] }[] = [];
  for (let round = 1; round <= APPROX_MAX_ROUNDS; round++) {
    const perturbed = perturbQuery(current, mode, round); // [tool modify]
    if (!perturbed) break;
    perturbedQueries.push(perturbed);
    onProgress?.(`round ${round}: ${perturbed.perturbations?.at(-1)}`);
    const known = new Set(approximate.map((m) => m.graphId));
    const found = await model1Match(perturbed, db.filter((g) => !known.has(g.id)), matchEmb); // [model_1 match]
    approximate = composeMatches(approximate, found, round); // [tool compose]
    rounds.push({ query: perturbed, newMatches: found.map((m) => ({ ...m, round })) });
    current = perturbed;
    if (approximate.filter((m) => (m.round ?? 0) > 0).length >= APPROX_TARGET_NEW) break;
  }
  return { perturbedQueries, finalQuery: current, matches: approximate, rounds };
}
