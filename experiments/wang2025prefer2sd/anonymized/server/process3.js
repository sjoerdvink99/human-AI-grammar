// Process 3 — assisted labeling of the working set.
// r9 + r11 + r13 + r18 -[human assign]-> r19
// -[model_4 assign]-> r20 + r21 -[tool_3 execute]-> r22 -[model_5 select]-> r23
// -[tool_4 evaluate]-> r24 -[human select]-> r25 -> (search pipeline, process2.js) -> r12_2 … r18_2
// -[human assign]-> back to r9 + r19 (loop)
import { callModel } from './llm.js';
import { dist, zscore } from './vec.js';

const vecCols = (row) => Object.keys(row).filter((k) => /^[gv]_/.test(k)).sort();
const describe = (item) =>
  Object.entries(item)
    .filter(([k]) => !/^[gv]_/.test(k))
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');

/** human assign: merge label edits into r19 (validated against r9 and the label set). */
export function assignR19(r9, r19, edits, labelSet) {
  const ws = new Set(r9.map((r) => r.id));
  const next = new Map(r19.map((x) => [x.id, x.label]));
  for (const { id, label } of edits) {
    if (!ws.has(id)) throw new Error(`r19: ${id} is not in the working set (r9)`);
    if (label === '' || label == null) next.delete(id);
    else if (!labelSet.includes(label)) throw new Error(`r19: unknown label "${label}"`);
    else next.set(id, label);
  }
  return [...next].map(([id, label]) => ({ id, label }));
}

/** model_4 assign: propose labels for unlabeled working-set items -> r20 (labels) + r21 (confidence). */
export async function assignR20R21(r9, r19, labelSet) {
  const labeled = new Map(r19.map((x) => [x.id, x.label]));
  const todo = r9.filter((r) => !labeled.has(r.id));
  if (!todo.length) return { r20: [], r21: [] };
  if (!r19.length) throw new Error('model_4 needs at least one human label in r19');
  const out = await callModel({
    role: 'model_4',
    system:
      'You are a careful data labeler. From a few labeled examples, you infer what each label means and assign one label to each unlabeled item, with a calibrated confidence.',
    prompt:
      `Allowed labels: ${JSON.stringify(labelSet)}\n\nLabeled examples:\n` +
      r9.filter((r) => labeled.has(r.id)).map((r) => `${r.id} [${labeled.get(r.id)}]: ${describe(r)}`).join('\n') +
      `\n\nUnlabeled items:\n${todo.map((r) => `${r.id}: ${describe(r)}`).join('\n')}\n\n` +
      'Return [{"id": string, "label": one allowed label, "confidence": number 0..1, "rationale": short string}] with one entry per unlabeled id.',
    validate: (arr) => {
      if (!Array.isArray(arr)) throw new Error('expected an array');
      const byId = new Map(arr.map((x) => [String(x.id), x]));
      return todo.map((r) => {
        const x = byId.get(r.id);
        if (!x) throw new Error(`no proposal for ${r.id}`);
        if (!labelSet.includes(x.label)) throw new Error(`label "${x.label}" for ${r.id} is not allowed`);
        return { id: r.id, label: x.label, confidence: Math.min(1, Math.max(0, Number(x.confidence) || 0)), rationale: String(x.rationale || '') };
      });
    },
  });
  return {
    r20: out.map(({ id, label }) => ({ id, label })),
    r21: out.map(({ id, confidence, rationale }) => ({ id, confidence, rationale })),
  };
}

function knn(r9, r19, k = 3) {
  const cols = vecCols(r9[0] || {});
  const Z = zscore(r9.map((r) => cols.map((c) => r[c])));
  const vec = Object.fromEntries(r9.map((r, i) => [r.id, Z[i]]));
  const labels = new Map(r19.map((x) => [x.id, x.label]));
  return (id, exclude = null) => {
    const nb = [...labels]
      .filter(([lid]) => lid !== id && lid !== exclude)
      .map(([lid, label]) => ({ label, d: dist(vec[id], vec[lid]) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, k);
    if (!nb.length) return { label: null, confidence: 0 };
    const votes = {};
    for (const n of nb) votes[n.label] = (votes[n.label] || 0) + 1 / (n.d + 1e-6);
    const [label, w] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    const total = Object.values(votes).reduce((s, x) => s + x, 0);
    return { label, confidence: +(w / total).toFixed(3) };
  };
}

/** tool_3 execute: run a kNN classifier trained on r19 over the working set, joined with r20/r21 -> r22. */
export function executeR22(r9, r19, r20, r21) {
  const predict = knn(r9, r19);
  const conf = new Map(r21.map((x) => [x.id, x]));
  return r20.map(({ id, label }) => {
    const p = predict(id);
    return {
      id,
      modelLabel: label,
      modelConfidence: conf.get(id)?.confidence ?? 0,
      rationale: conf.get(id)?.rationale ?? '',
      knnLabel: p.label,
      knnConfidence: p.confidence,
      agree: p.label === label,
    };
  });
}

/** model_5 select: pick the items most worth a human review -> r23. */
export async function selectR23(r9, r19, r22, max = 6) {
  if (!r22.length) return [];
  const items = new Map(r9.map((r) => [r.id, r]));
  const ids = new Set(r22.map((x) => x.id));
  return callModel({
    role: 'model_5',
    system:
      'You are an active-learning advisor. Given automatic label predictions from two sources, you choose the items whose human review would most improve the labeling: disagreements, low confidence, and items unlike any labeled example.',
    prompt:
      `Human-labeled so far: ${r19.length} items (${[...new Set(r19.map((x) => x.label))].join(', ')}).\n\nPredictions:\n` +
      r22
        .map((x) => `${x.id}: model=${x.modelLabel} (${x.modelConfidence}), knn=${x.knnLabel} (${x.knnConfidence}), agree=${x.agree}; ${describe(items.get(x.id))}`)
        .join('\n') +
      `\n\nChoose at most ${max} items. Return [{"id": string, "priority": number 1..${max} (1 = review first), "why": short string}].`,
    validate: (arr) => {
      if (!Array.isArray(arr)) throw new Error('expected an array');
      const seen = new Set();
      return arr
        .filter((x) => ids.has(String(x.id)) && !seen.has(String(x.id)) && seen.add(String(x.id)))
        .slice(0, max)
        .map((x, i) => ({ id: String(x.id), priority: Number(x.priority) || i + 1, why: String(x.why || '') }))
        .sort((a, b) => a.priority - b.priority);
    },
  });
}

/** tool_4 evaluate: labeling metrics -> r24. */
export function evaluateR24(r9, r19, r22, r23) {
  const dist = {};
  for (const x of r19) dist[x.label] = (dist[x.label] || 0) + 1;
  let loo = null;
  if (r19.length >= 2) {
    const predict = knn(r9, r19);
    const hits = r19.filter((x) => predict(x.id, x.id).label === x.label).length;
    loo = +(hits / r19.length).toFixed(3);
  }
  return {
    workingSet: r9.length,
    labeled: r19.length,
    coverage: +(r9.length ? r19.length / r9.length : 0).toFixed(3),
    labelDistribution: dist,
    knnLeaveOneOutAccuracy: loo,
    modelKnnAgreement: r22.length ? +(r22.filter((x) => x.agree).length / r22.length).toFixed(3) : null,
    reviewQueue: r23.length,
  };
}

/** P3.2–P3.5 in order. */
export async function runAssistRound(r9, r19, labelSet, onProgress = () => {}) {
  onProgress('model_4: proposing labels');
  const { r20, r21 } = await assignR20R21(r9, r19, labelSet);
  onProgress('tool_3: running kNN classifier');
  const r22 = executeR22(r9, r19, r20, r21);
  onProgress('model_5: choosing items to review');
  const r23 = await selectR23(r9, r19, r22);
  onProgress('tool_4: computing labeling metrics');
  const r24 = evaluateR24(r9, r19, r22, r23);
  return { r20, r21, r22, r23, r24, at: new Date().toISOString() };
}
