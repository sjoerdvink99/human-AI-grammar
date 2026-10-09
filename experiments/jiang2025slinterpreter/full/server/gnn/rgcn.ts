// model_2: a two-layer relational graph convolutional network with one learnable
// importance weight per relation type, and a DistMult decoder that scores gene pairs
// for synthetic lethality. [model_2 train] and the scoring half of [model_2 predict].
import type { KG } from '../../shared/types.ts';
import { mulberry32 } from '../util/random.ts';
import { Adam, Mat, Tape, type Sparse } from './autodiff.ts';

export const NODE_TYPES = ['Gene', 'Pathway', 'BiologicalProcess', 'CellularComponent', 'MolecularFunction', 'Drug'] as const;

/** trained_model_n */
export interface TrainedModel {
  nodeIds: string[];
  hidden: number;
  embeddings: number[]; // N x hidden, final-layer node embeddings
  decoder: number[]; // DistMult diagonal
  bias: number;
  relations: string[];
  relationWeights: number[]; // softplus(alpha_r) of layer 1 and 2, averaged
  lossHistory: number[];
}

export interface TrainOptions {
  hidden?: number;
  epochs?: number;
  lr?: number;
  seed?: number;
  onEpoch?: (epoch: number, loss: number) => void;
}

function buildAdjacency(kg: KG, index: Map<string, number>, relations: string[]): Sparse[] {
  const n = index.size;
  const deg = new Float64Array(n);
  for (const e of kg.edges) {
    deg[index.get(e.source)!]++;
    deg[index.get(e.target)!]++;
  }
  return relations.map((r) => {
    const lists: number[][] = Array.from({ length: n }, () => []);
    for (const e of kg.edges) {
      if (e.relation !== r) continue;
      const s = index.get(e.source)!;
      const t = index.get(e.target)!;
      lists[s].push(t);
      lists[t].push(s);
    }
    return {
      n,
      rowsIdx: lists.map((l) => Int32Array.from(l)),
      vals: lists.map((l, u) => Float64Array.from(l.map(() => 1 / Math.max(1, deg[u])))),
    };
  });
}

export async function trainModel(
  kg: KG,
  geneFeatures: Record<string, number[]>,
  positives: [string, string][],
  forbidNegatives: Set<string>,
  opts: TrainOptions = {},
): Promise<TrainedModel> {
  const { hidden = 32, epochs = 160, lr = 0.01, seed = 13 } = opts;
  const rnd = mulberry32(seed);
  const nodeIds = kg.nodes.map((n) => n.id);
  const index = new Map(nodeIds.map((id, i) => [id, i]));
  const relations = Array.from(new Set(kg.edges.map((e) => e.relation))).sort();
  const adj = buildAdjacency(kg, index, relations);

  const featDim = Object.values(geneFeatures)[0].length;
  const inDim = featDim + NODE_TYPES.length;
  const X = new Mat(nodeIds.length, inDim);
  kg.nodes.forEach((node, i) => {
    const f = geneFeatures[node.id];
    if (f) f.forEach((v, j) => (X.data[i * inDim + j] = v));
    X.data[i * inDim + featDim + NODE_TYPES.indexOf(node.type)] = 1;
  });

  const scale1 = Math.sqrt(2 / inDim);
  const scale2 = Math.sqrt(2 / hidden);
  const P = {
    Ws1: Mat.randn(inDim, hidden, rnd, scale1),
    Wn1: Mat.randn(inDim, hidden, rnd, scale1),
    b1: Mat.fill(1, hidden, 0),
    a1: Mat.fill(1, relations.length, 0.5),
    Ws2: Mat.randn(hidden, hidden, rnd, scale2),
    Wn2: Mat.randn(hidden, hidden, rnd, scale2),
    b2: Mat.fill(1, hidden, 0),
    a2: Mat.fill(1, relations.length, 0.5),
    d: Mat.fill(1, hidden, 0.1),
    bias: Mat.fill(1, 1, 0),
  };
  const opt = new Adam(Object.values(P), lr);

  const forward = (tape: Tape) => {
    const h1 = tape.relu(tape.add(tape.add(tape.matmul(X, P.Ws1), tape.matmul(tape.relationalAggregate(adj, X, P.a1), P.Wn1)), P.b1));
    const h2 = tape.add(tape.add(tape.matmul(h1, P.Ws2), tape.matmul(tape.relationalAggregate(adj, h1, P.a2), P.Wn2)), P.b2);
    return h2;
  };

  const genes = kg.nodes.filter((n) => n.type === 'Gene').map((n) => n.id);
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const lossHistory: number[] = [];
  for (let epoch = 0; epoch < epochs; epoch++) {
    const tape = new Tape();
    opt.zeroGrad();
    const h = forward(tape);
    const pairs: [string, string, number][] = positives.map(([a, b]) => [a, b, 1]);
    while (pairs.length < positives.length * 3) {
      const a = genes[Math.floor(rnd() * genes.length)];
      const b = genes[Math.floor(rnd() * genes.length)];
      if (a !== b && !forbidNegatives.has(key(a, b))) pairs.push([a, b, 0]);
    }
    const pa = Int32Array.from(pairs.map((p) => index.get(p[0])!));
    const pb = Int32Array.from(pairs.map((p) => index.get(p[1])!));
    const labels = Float64Array.from(pairs.map((p) => p[2]));
    const loss = tape.bce(tape.pairLogits(h, P.d, P.bias, pa, pb), labels);
    tape.backward(loss);
    opt.step();
    lossHistory.push(loss.data[0]);
    opts.onEpoch?.(epoch, loss.data[0]);
    if (epoch % 10 === 0) await new Promise((r) => setImmediate(r)); // keep server responsive
  }

  const h = forward(new Tape());
  const sp = (x: number) => Math.log1p(Math.exp(x));
  return {
    nodeIds,
    hidden,
    embeddings: Array.from(h.data),
    decoder: Array.from(P.d.data),
    bias: P.bias.data[0],
    relations,
    relationWeights: relations.map((_, r) => (sp(P.a1.data[r]) + sp(P.a2.data[r])) / 2),
    lossHistory,
  };
}

export function embeddingOf(model: TrainedModel, id: string): number[] | null {
  const i = model.nodeIds.indexOf(id);
  if (i < 0) return null;
  return model.embeddings.slice(i * model.hidden, (i + 1) * model.hidden);
}

export function makeScorer(model: TrainedModel) {
  const index = new Map(model.nodeIds.map((id, i) => [id, i]));
  const H = model.hidden;
  return (a: string, b: string) => {
    const ia = index.get(a)!;
    const ib = index.get(b)!;
    let s = model.bias;
    for (let j = 0; j < H; j++) s += model.embeddings[ia * H + j] * model.decoder[j] * model.embeddings[ib * H + j];
    return 1 / (1 + Math.exp(-s));
  };
}
