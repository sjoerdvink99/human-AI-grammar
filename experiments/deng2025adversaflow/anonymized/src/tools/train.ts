import type { Adapter, TrainRecord } from '../types';
import { cosine, fitIdf, vectorize } from './embed';

/**
 * tool_2 train — a demonstration-retrieval adapter for the student model (model_2).
 *
 * Parameters: one log-weight w_i per training record. For a query q, the adapter's distribution over
 * records is p_i ∝ exp(τ·cos(x_q, x_i) + w_i) (x = prompt vectors). The objective is the expected
 * similarity of the retrieved completions to the query's reference completion,
 * E_p[cos(y_i, y_q)], so loss = 1 − E. The gradient w.r.t. w_i is p_i (c_i − E); we ascend it with
 * L2 regularisation. Train queries are leave-one-out over the records; val queries are r9.
 * At inference the top-k records under p are given to model_2 as demonstrations.
 */
interface Query {
  prompt: string;
  completion: string;
}

const TEMPERATURE = 8;
const L2 = 0.01;

function featurize(records: TrainRecord[], extra: Query[]) {
  const idf = fitIdf([...records.flatMap((r) => [r.prompt, r.completion]), ...extra.flatMap((q) => [q.prompt, q.completion])]);
  const X = records.map((r) => vectorize(r.prompt, idf));
  const Y = records.map((r) => vectorize(r.completion, idf));
  return { idf, X, Y };
}

function distribution(xq: number[], X: number[][], w: number[], exclude = -1) {
  const logits = X.map((x, i) => (i === exclude ? -Infinity : TEMPERATURE * cosine(xq, x) + w[i]));
  const m = Math.max(...logits);
  const e = logits.map((l) => (l === -Infinity ? 0 : Math.exp(l - m)));
  const z = e.reduce((a, b) => a + b, 0) || 1;
  return e.map((x) => x / z);
}

function lossOn(queries: { xq: number[]; yq: number[]; exclude: number }[], X: number[][], Y: number[][], w: number[]) {
  if (!queries.length) return null;
  let total = 0;
  for (const q of queries) {
    const p = distribution(q.xq, X, w, q.exclude);
    total += 1 - p.reduce((a, pi, i) => a + pi * cosine(Y[i], q.yq), 0);
  }
  return total / queries.length;
}

export function trainAdapter(
  records: TrainRecord[], // r11
  val: Query[], // r9 (resolved against r7)
  opts: { epochs: number; learningRate: number },
  init?: Adapter, // when continuing training (process 5)
): { lossCurve: number[]; adapter: Adapter } {
  const { X, Y, idf } = featurize(records, val);
  const prev = new Map(init ? init.records.map((r, i) => [r.id, init.logWeights[i]]) : []);
  let w = records.map((r) => prev.get(r.id) ?? 0);
  const trainQ = records.map((r, i) => ({ xq: X[i], yq: Y[i], exclude: i }));
  const valQ = val.map((v) => ({ xq: vectorize(v.prompt, idf), yq: vectorize(v.completion, idf), exclude: -1 }));
  const startEpoch = init ? (init.checkpoints.at(-1)?.epoch ?? 0) : 0;
  const checkpoints: Adapter['checkpoints'] = init ? init.checkpoints.slice() : [];
  const lossCurve: number[] = [];
  if (!init) {
    const l0 = lossOn(trainQ, X, Y, w) ?? 0;
    checkpoints.push({ epoch: 0, logWeights: w.slice(), trainLoss: l0, valLoss: lossOn(valQ, X, Y, w) });
    lossCurve.push(l0);
  }
  for (let e = 1; e <= opts.epochs; e++) {
    const grad = new Array(w.length).fill(0);
    for (const q of trainQ) {
      const p = distribution(q.xq, X, w, q.exclude);
      const c = Y.map((y) => cosine(y, q.yq));
      const E = p.reduce((a, pi, i) => a + pi * c[i], 0);
      for (let i = 0; i < w.length; i++) grad[i] += (p[i] * (c[i] - E)) / trainQ.length;
    }
    w = w.map((wi, i) => wi + opts.learningRate * (grad[i] - L2 * wi));
    const trainLoss = lossOn(trainQ, X, Y, w) ?? 0;
    lossCurve.push(trainLoss);
    checkpoints.push({ epoch: startEpoch + e, logWeights: w.slice(), trainLoss, valLoss: lossOn(valQ, X, Y, w) });
  }
  return {
    lossCurve,
    adapter: { records, logWeights: w, temperature: TEMPERATURE, checkpoints, version: (init?.version ?? 0) + 1 },
  };
}

/** Used by model_2 generate with r13: top-k demonstrations for an instruction. */
export function retrieveDemos(adapter: Adapter, instruction: string, k: number) {
  if (!adapter.records.length) return [];
  const { X, idf } = featurize(adapter.records, []);
  const p = distribution(vectorize(instruction, idf), X, adapter.logWeights);
  return p
    .map((pi, i) => ({ pi, r: adapter.records[i] }))
    .sort((a, b) => b.pi - a.pi)
    .slice(0, k)
    .map(({ r }) => ({ instruction: r.prompt, response: r.completion }));
}

/** Process 6 · [tool_1 execute]: r38 (epoch) + r13 → r39 (that checkpoint's weight vector). */
export function exportCheckpoint(adapter: Adapter, epoch: number): number[] {
  const cp = adapter.checkpoints.find((c) => c.epoch === epoch);
  if (!cp) throw new Error(`No checkpoint for epoch ${epoch}`);
  return cp.logWeights.slice();
}
