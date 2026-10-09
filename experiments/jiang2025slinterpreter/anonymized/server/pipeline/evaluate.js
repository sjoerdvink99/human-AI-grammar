// process 1, step 7 — [tool_1 evaluate]
//   ... + (r10 tabular) + (r11 graph)*  ->  + (r12 evaluation tabular)
//
// Deterministic scoring of the prediction table against the `serves` edges that [tool_1 compose]
// held out of the graph. Positives are the held-out pairs; negatives are all other pairs that are
// not training edges. Reported overall and per task category.

function auroc(positives, negatives) {
  if (positives.length === 0 || negatives.length === 0) return null;
  const all = [
    ...positives.map((score) => ({ score, y: 1 })),
    ...negatives.map((score) => ({ score, y: 0 })),
  ].sort((a, b) => a.score - b.score);
  // average ranks, handling ties
  let i = 0;
  let positiveRankSum = 0;
  while (i < all.length) {
    let j = i;
    while (j + 1 < all.length && all[j + 1].score === all[i].score) j += 1;
    const averageRank = (i + j + 2) / 2;
    for (let k = i; k <= j; k += 1) if (all[k].y === 1) positiveRankSum += averageRank;
    i = j + 1;
  }
  const n1 = positives.length;
  const n0 = negatives.length;
  return (positiveRankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

function auprc(positives, negatives) {
  if (positives.length === 0) return null;
  const all = [
    ...positives.map((score) => ({ score, y: 1 })),
    ...negatives.map((score) => ({ score, y: 0 })),
  ].sort((a, b) => b.score - a.score);
  let tp = 0;
  let fp = 0;
  let previousRecall = 0;
  let area = 0;
  for (const item of all) {
    if (item.y === 1) tp += 1;
    else fp += 1;
    const precision = tp / (tp + fp);
    const recall = tp / positives.length;
    area += precision * (recall - previousRecall);
    previousRecall = recall;
  }
  return area;
}

function rankMetrics(rows, k) {
  // Per task with at least one held-out positive: rank of its best held-out positive
  // among all non-training candidates for that task.
  const byTask = new Map();
  for (const row of rows) {
    if (row.known) continue;
    if (!byTask.has(row.task)) byTask.set(row.task, []);
    byTask.get(row.task).push(row);
  }
  const reciprocal = [];
  const hits = [];
  for (const candidates of byTask.values()) {
    const ordered = [...candidates].sort((a, b) => b.score - a.score);
    const position = ordered.findIndex((row) => row.heldOut);
    if (position < 0) continue;
    reciprocal.push(1 / (position + 1));
    hits.push(position < k ? 1 : 0);
  }
  if (reciprocal.length === 0) return { mrr: null, hits: null, tasks: 0 };
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
  return { mrr: mean(reciprocal), hits: mean(hits), tasks: reciprocal.length };
}

function metricsFor(rows, label, k) {
  const candidates = rows.filter((row) => !row.known);
  const positives = candidates.filter((row) => row.heldOut).map((row) => row.score);
  const negatives = candidates.filter((row) => !row.heldOut).map((row) => row.score);
  const { mrr, hits, tasks } = rankMetrics(rows, k);
  return {
    group: label,
    heldOut: positives.length,
    candidates: candidates.length,
    auroc: auroc(positives, negatives),
    auprc: auprc(positives, negatives),
    [`hits_at_${k}`]: hits,
    mrr,
    tasksScored: tasks,
  };
}

export const HITS_K = 5;

export function evaluate(predictions, explanations = []) {
  const rows = predictions.rows;
  const categories = [...new Set(rows.map((row) => row.category))].sort();
  const table = [metricsFor(rows, 'overall', HITS_K)];
  for (const category of categories) {
    table.push(metricsFor(rows.filter((row) => row.category === category), category, HITS_K));
  }
  return {
    columns: ['group', 'heldOut', 'candidates', 'auroc', 'auprc', `hits_at_${HITS_K}`, 'mrr'],
    rows: table,
    explanationsScored: explanations.length,
    computedAt: new Date().toISOString(),
  };
}
