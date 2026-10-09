// In-memory store of every representation of the design, keyed by its grammar identifier.
// Nothing is persisted between server restarts except the model_1 response cache (server/cache).

import {
  capabilityGraph,
  librarySnippets,
  taskDescriptions,
  usageGraph,
} from './data/dataset.js';
import { compose, graphSummary } from './pipeline/compose.js';
import { evaluate } from './pipeline/evaluate.js';
import { extract } from './pipeline/extract.js';
import { composeFeatures } from './pipeline/features.js';
import { predict, train } from './pipeline/gnn.js';
import { modify } from './pipeline/modify.js';
import { translate } from './pipeline/translate.js';

/**
 * A round holds one version of the graph and everything model_2 produced from it:
 * round 1 is r5_1/r9_1/r10_1/r11_1/r12_1, round 2 is r5_2/r9_2/r10_2/r11_2/r12_2, and so on.
 */
export const store = {
  r1_1: null,
  r2_1: null,
  r3_1: null,
  r4_1: null,
  r6_1: null,
  r7_1: null,
  r8_1: null,
  rounds: [],
  log: [],
  running: false,
};

function note(step, detail) {
  store.log.push({ at: new Date().toISOString(), step, detail });
}

export function roundPayload(round) {
  if (!round) return null;
  return {
    round: round.round,
    graph: round.graph,
    graphSummary: graphSummary(round.graph),
    weights: { dims: round.weights.dims, loss: round.weights.loss, history: round.weights.history, epochs: round.weights.epochs },
    predictions: round.predictions,
    explanations: round.explanations,
    evaluation: round.evaluation,
    embeddings: round.embeddings,
    edits: round.graph.edits ?? [],
    rationale: round.graph.rationale ?? '',
  };
}

/** model_2 train -> model_2 predict -> tool_1 evaluate, for any version of the graph. */
export function runModelSteps(graph, features, { seed = 7 } = {}) {
  const weights = train(graph, features, { seed });
  note('[model_2 train]', `round ${graph.round}: final loss ${weights.loss.toFixed(4)}`);
  const { predictions, explanations, embeddings } = predict(graph, features, weights);
  note('[model_2 predict]', `round ${graph.round}: ${predictions.rows.length} pairs scored, ${explanations.length} explanations`);
  const evaluation = evaluate(predictions, explanations);
  note('[tool_1 evaluate]', `round ${graph.round}: AUROC ${fmt(evaluation.rows[0].auroc)}`);
  return { round: graph.round, graph, weights, predictions, explanations, evaluation, embeddings };
}

const fmt = (x) => (typeof x === 'number' ? x.toFixed(3) : 'n/a');

/** Process 1, end to end. */
export async function runProcess1() {
  store.running = true;
  store.log = [];
  try {
    store.r1_1 = capabilityGraph();
    store.r2_1 = usageGraph();
    store.r3_1 = librarySnippets();
    store.r4_1 = taskDescriptions();
    note('input', `r1_1 ${store.r1_1.links.length} links, r2_1 ${store.r2_1.links.length} links, r3_1 ${store.r3_1.length} snippets, r4_1 ${store.r4_1.length} descriptions`);

    const r5_1 = compose(store.r1_1, store.r2_1);
    note('[tool_1 compose]', `r5_1: ${r5_1.nodes.length} nodes, ${r5_1.links.length} links, ${r5_1.heldOut.length} serves edges held out`);

    store.r6_1 = extract(store.r3_1);
    note('[tool_1 extract]', `r6_1: ${store.r6_1.length} code descriptor vectors`);

    store.r7_1 = await translate(store.r4_1);
    note('[model_1 translate]', `r7_1: ${store.r7_1.length} semantic vectors from task descriptions`);

    store.r8_1 = composeFeatures(r5_1, store.r6_1, store.r7_1);
    note('[tool_1 compose]', `r8_1: ${store.r8_1.length} node feature vectors`);

    const round = runModelSteps(r5_1, store.r8_1);
    store.rounds = [round];
    return round;
  } finally {
    store.running = false;
  }
}

/** Process 3, steps 5-8: apply the edit record and rerun model_2 and the evaluation. */
export function runScenario(record, rationale) {
  const base = store.rounds[0];
  if (!base) throw new Error('process 1 has not been run yet');
  const r5_2 = modify(base.graph, record, rationale);
  // Every scenario is a version 2 of the graph; `round` distinguishes successive turns of the loop.
  r5_2.round = store.rounds.length + 1;
  r5_2.version = 2;
  note('[tool_1 modify]', `r5_2 (round ${r5_2.round}): ${r5_2.edits.map((e) => `${e.op} ${e.source} ${e.relation} ${e.target} (${e.effect})`).join('; ')}`);
  const round = runModelSteps(r5_2, store.r8_1);
  store.rounds.push(round);
  return round;
}

export function latestRound() {
  return store.rounds.at(-1) ?? null;
}

export function roundByNumber(n) {
  return store.rounds.find((round) => round.round === Number(n)) ?? null;
}

/** Process 3's closing [human select]: go back to the state of r5_1, keeping earlier rounds. */
export function revertToRound1() {
  if (store.rounds.length === 0) throw new Error('process 1 has not been run yet');
  note('[human select]', 'reverted to r5_1; earlier rounds kept for comparison');
  return store.rounds[0];
}
