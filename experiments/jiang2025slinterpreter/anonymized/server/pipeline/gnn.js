// process 1, steps 5 and 6 — [model_2 train] and [model_2 predict]
//   (r5 graph) + (r8_1 numeric)*            ->  + (r9 numeric)        weights
//   (r5 graph) + (r8_1 numeric)* + (r9)     ->  + (r10 tabular) + (r11 graph)*
//
// model_2 is a learned, non-generative model: a simple graph neural network. Node features
// (r8_1) are propagated twice over the symmetrically normalised adjacency of r5 (SGC-style),
// projected through one tanh layer, and scored with a DistMult decoder for the `serves`
// relation. Training uses logistic loss over the `serves` edges present in r5 against sampled
// non-edges. r9 is the weight set { W, relation }. Everything runs in process, in JavaScript.
//
// The same functions are used for the retraining steps of process 3; the version of the graph
// handed in decides whether the result is r9_1/r10_1/r11_1 or r9_2/r10_2/r11_2.

import { FEATURE_DIM } from './features.js';

export const EMBED_DIM = 24;
const PROPAGATION_STEPS = 2;
const NEGATIVES_PER_POSITIVE = 4;

/** Training hyper-parameters of model_2. */
export const HYPER = {
  epochs: 1500,
  learningRate: 8,
  weightDecay: 1e-4,
};

/** Override the hyper-parameters (used by the tuning script and the tests). */
export function setHyper(values) {
  Object.assign(HYPER, values);
}

/** Small deterministic PRNG so a run is reproducible. */
function rng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function buildIndex(graph, features) {
  const order = graph.nodes.map((node) => node.id);
  const index = new Map(order.map((id, i) => [id, i]));
  const byId = new Map(features.map((entry) => [entry.id, entry.vector]));
  const X = order.map((id) => byId.get(id) ?? new Array(FEATURE_DIM).fill(0));
  return { order, index, X };
}

/** Symmetrically normalised adjacency with self loops, applied PROPAGATION_STEPS times. */
function propagate(graph, index, X) {
  const n = index.size;
  const neighbours = Array.from({ length: n }, () => []);
  for (const link of graph.links) {
    const a = index.get(link.source);
    const b = index.get(link.target);
    if (a === undefined || b === undefined) continue;
    neighbours[a].push(b);
    neighbours[b].push(a);
  }
  const degree = neighbours.map((list) => list.length + 1);
  let current = X.map((row) => Float64Array.from(row));
  for (let step = 0; step < PROPAGATION_STEPS; step += 1) {
    const next = Array.from({ length: n }, () => new Float64Array(FEATURE_DIM));
    for (let i = 0; i < n; i += 1) {
      const selfWeight = 1 / degree[i];
      for (let f = 0; f < FEATURE_DIM; f += 1) next[i][f] += selfWeight * current[i][f];
      for (const j of neighbours[i]) {
        const weight = 1 / Math.sqrt(degree[i] * degree[j]);
        for (let f = 0; f < FEATURE_DIM; f += 1) next[i][f] += weight * current[j][f];
      }
    }
    current = next;
  }
  return current;
}

function embed(propagated, W) {
  return propagated.map((row) => {
    const z = new Float64Array(EMBED_DIM);
    for (let d = 0; d < EMBED_DIM; d += 1) {
      let sum = 0;
      for (let f = 0; f < FEATURE_DIM; f += 1) sum += row[f] * W[f][d];
      z[d] = Math.tanh(sum);
    }
    return z;
  });
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function score(z, relation, a, b) {
  let sum = 0;
  for (let d = 0; d < EMBED_DIM; d += 1) sum += z[a][d] * relation[d] * z[b][d];
  return sum;
}

/**
 * [model_2 train] — returns r9: { W, relation, dims, history, loss }.
 */
export function train(graph, features, { seed = 7 } = {}) {
  const { order, index, X } = buildIndex(graph, features);
  const propagated = propagate(graph, index, X);

  const libraries = order.filter((id, i) => graph.nodes[i].type === 'library');
  const tasks = order.filter((id, i) => graph.nodes[i].type === 'task');
  const taskIndices = tasks.map((id) => index.get(id));

  const positives = graph.links
    .filter((link) => link.relation === 'serves')
    .map((link) => [index.get(link.source), index.get(link.target)])
    .filter(([a, b]) => a !== undefined && b !== undefined);
  const positiveKeys = new Set(positives.map(([a, b]) => `${a}|${b}`));

  const random = rng(seed);
  const W = Array.from({ length: FEATURE_DIM }, () =>
    Float64Array.from({ length: EMBED_DIM }, () => (random() - 0.5) * 0.6),
  );
  const relation = Float64Array.from({ length: EMBED_DIM }, () => 0.5 + random() * 0.5);

  const history = [];
  for (let epoch = 0; epoch < HYPER.epochs; epoch += 1) {
    const z = embed(propagated, W);
    const gradW = Array.from({ length: FEATURE_DIM }, () => new Float64Array(EMBED_DIM));
    const gradRelation = new Float64Array(EMBED_DIM);
    let loss = 0;
    let samples = 0;

    const examples = [];
    for (const [a, b] of positives) {
      examples.push([a, b, 1]);
      for (let k = 0; k < NEGATIVES_PER_POSITIVE; k += 1) {
        let negative;
        do {
          negative = taskIndices[Math.floor(random() * taskIndices.length)];
        } while (positiveKeys.has(`${a}|${negative}`));
        examples.push([a, negative, 0]);
      }
    }

    for (const [a, b, y] of examples) {
      const s = score(z, relation, a, b);
      const p = sigmoid(s);
      loss += -(y * Math.log(p + 1e-9) + (1 - y) * Math.log(1 - p + 1e-9));
      samples += 1;
      const dS = p - y;
      for (let d = 0; d < EMBED_DIM; d += 1) {
        gradRelation[d] += dS * z[a][d] * z[b][d];
        const dza = dS * relation[d] * z[b][d] * (1 - z[a][d] * z[a][d]);
        const dzb = dS * relation[d] * z[a][d] * (1 - z[b][d] * z[b][d]);
        for (let f = 0; f < FEATURE_DIM; f += 1) {
          const xa = propagated[a][f];
          const xb = propagated[b][f];
          if (xa !== 0) gradW[f][d] += dza * xa;
          if (xb !== 0) gradW[f][d] += dzb * xb;
        }
      }
    }

    const scale = HYPER.learningRate / Math.max(1, samples);
    for (let d = 0; d < EMBED_DIM; d += 1) {
      relation[d] -= scale * gradRelation[d] + HYPER.weightDecay * relation[d];
      for (let f = 0; f < FEATURE_DIM; f += 1) {
        W[f][d] -= scale * gradW[f][d] + HYPER.weightDecay * W[f][d];
      }
    }
    if (epoch % 25 === 0 || epoch === HYPER.epochs - 1) {
      history.push({ epoch, loss: loss / Math.max(1, samples) });
    }
  }

  return {
    W: W.map((row) => Array.from(row)),
    relation: Array.from(relation),
    dims: { features: FEATURE_DIM, embed: EMBED_DIM },
    epochs: HYPER.epochs,
    history,
    loss: history.at(-1).loss,
    counts: { libraries: libraries.length, tasks: tasks.length, positives: positives.length },
  };
}

const EXPLANATION_LIMIT = 6;

/**
 * Explanation subgraph for one (library, task) pair: the capability paths that connect them,
 * ranked by how much the trained model's own relation-weighted alignment flows through them.
 * One entry of r11.
 */
function explain(pair, context) {
  const { z, relation, index, provides, requires, related, nodeType } = context;
  const li = index.get(pair.library);
  const ti = index.get(pair.task);
  const paths = [];

  const libraryCaps = provides.get(pair.library) ?? new Set();
  const taskCaps = requires.get(pair.task) ?? new Set();

  const through = (capability) => {
    const ci = index.get(capability);
    if (ci === undefined) return 0;
    const left = score(z, relation, li, ci);
    const right = score(z, relation, ci, ti);
    return Math.tanh(left) * Math.tanh(right);
  };

  for (const capability of libraryCaps) {
    if (taskCaps.has(capability)) {
      paths.push({
        kind: 'shared capability',
        nodes: [pair.library, capability, pair.task],
        relations: ['provides', 'requires'],
        weight: through(capability),
      });
    }
  }
  for (const capability of libraryCaps) {
    for (const neighbour of related.get(capability) ?? []) {
      if (!taskCaps.has(neighbour)) continue;
      paths.push({
        kind: 'related capability',
        nodes: [pair.library, capability, neighbour, pair.task],
        relations: ['provides', 'related_to', 'requires'],
        weight: 0.6 * through(capability) * Math.tanh(score(z, relation, index.get(neighbour), ti)),
      });
    }
  }
  for (const [library, task] of context.serves) {
    if (task !== pair.task || library === pair.library) continue;
    const shared = [...(provides.get(library) ?? [])].filter((cap) => libraryCaps.has(cap));
    if (shared.length === 0) continue;
    paths.push({
      kind: 'peer library',
      nodes: [pair.library, shared[0], library, pair.task],
      relations: ['provides', 'provided_by', 'serves'],
      weight: 0.5 * through(shared[0]),
    });
  }

  paths.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  const top = paths.slice(0, EXPLANATION_LIMIT);

  const nodes = new Map();
  const links = [];
  for (const path of top) {
    for (const id of path.nodes) {
      if (!nodes.has(id)) nodes.set(id, { id, type: nodeType.get(id) ?? 'capability' });
    }
    for (let i = 0; i < path.relations.length; i += 1) {
      links.push({
        source: path.nodes[i],
        target: path.nodes[i + 1],
        relation: path.relations[i],
        weight: path.weight,
      });
    }
  }
  return {
    id: `${pair.library}->${pair.task}`,
    library: pair.library,
    task: pair.task,
    paths: top,
    nodes: [...nodes.values()],
    links,
  };
}

const EXPLAIN_TOP = 240;

/**
 * [model_2 predict] — returns { predictions (r10), explanations (r11) }.
 * r10 holds every library × task pair that is not a training edge, ranked per task.
 */
export function predict(graph, features, weights) {
  const { order, index, X } = buildIndex(graph, features);
  const propagated = propagate(graph, index, X);
  const W = weights.W;
  const relation = weights.relation;
  const z = embed(propagated, W);

  const nodeType = new Map(graph.nodes.map((node) => [node.id, node.type]));
  const category = new Map(graph.nodes.map((node) => [node.id, node.category]));
  const libraries = order.filter((id) => nodeType.get(id) === 'library');
  const tasks = order.filter((id) => nodeType.get(id) === 'task');

  const provides = new Map();
  const requires = new Map();
  const related = new Map();
  const trainEdges = new Set();
  const serves = [];
  for (const link of graph.links) {
    if (link.relation === 'provides') {
      if (!provides.has(link.source)) provides.set(link.source, new Set());
      provides.get(link.source).add(link.target);
    } else if (link.relation === 'requires') {
      if (!requires.has(link.source)) requires.set(link.source, new Set());
      requires.get(link.source).add(link.target);
    } else if (link.relation === 'related_to') {
      if (!related.has(link.source)) related.set(link.source, new Set());
      if (!related.has(link.target)) related.set(link.target, new Set());
      related.get(link.source).add(link.target);
      related.get(link.target).add(link.source);
    } else if (link.relation === 'serves') {
      trainEdges.add(`${link.source}|${link.target}`);
      serves.push([link.source, link.target]);
    }
  }
  const heldOut = new Set((graph.heldOut ?? []).map((edge) => `${edge.source}|${edge.target}`));

  const rows = [];
  for (const task of tasks) {
    const ti = index.get(task);
    const forTask = [];
    for (const library of libraries) {
      const key = `${library}|${task}`;
      const raw = score(z, relation, index.get(library), ti);
      forTask.push({
        library,
        task,
        category: category.get(task) ?? 'unknown',
        score: sigmoid(raw),
        logit: raw,
        known: trainEdges.has(key),
        heldOut: heldOut.has(key),
      });
    }
    forTask.sort((a, b) => b.score - a.score);
    forTask.forEach((row, i) => {
      row.rank = i + 1;
      row.rankAmongCandidates = forTask.filter((other) => !other.known).indexOf(row) + 1;
    });
    rows.push(...forTask);
  }
  rows.sort((a, b) => b.score - a.score);

  const context = { z, relation, index, provides, requires, related, nodeType, serves };
  const explainFor = rows
    .filter((row) => !row.known)
    .slice(0, EXPLAIN_TOP)
    .concat(rows.filter((row) => row.heldOut));
  const explanations = [];
  const done = new Set();
  for (const row of explainFor) {
    const id = `${row.library}->${row.task}`;
    if (done.has(id)) continue;
    done.add(id);
    explanations.push(explain(row, context));
  }

  return {
    predictions: {
      columns: ['library', 'task', 'category', 'score', 'rank', 'known', 'heldOut'],
      rows,
    },
    explanations,
    embeddings: order.map((id, i) => ({ id, type: nodeType.get(id), vector: Array.from(z[i]) })),
  };
}
