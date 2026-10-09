// process 1, step 3 — [model_1 translate]
//   (r5_1 graph) + (r6_1 numeric)* + (r4_1 language)*  ->  (r5_1 graph) + (r6_1 numeric)* + (r7_1 numeric)*
//
// The generative model reads each task description (r4_1, natural language) and translates it
// into a rating on twelve fixed interpretable axes (r7_1, numeric). One prompt for the whole
// operation; the reply is validated and repaired before it is accepted, and every component is
// clamped into [0, 1] so no bad output can reach [tool_1 compose].

import { callModelJson } from '../llm.js';

export const SEMANTIC_AXES = [
  'data_volume',
  'statistical_modelling',
  'realtime_interaction',
  'visual_output',
  'persistence',
  'network_io',
  'text_or_language',
  'numeric_computation',
  'infrastructure',
  'testing_or_verification',
  'user_interface',
  'automation',
];

function buildPrompt(tasks) {
  const list = tasks
    .map((task, index) => `${index + 1}. id: ${task.id}\n   description: ${task.description}`)
    .join('\n');
  return `You are scoring software engineering tasks on fixed semantic axes so that they can be compared numerically.

Axes, in this exact order:
${SEMANTIC_AXES.map((axis, i) => `${i + 1}. ${axis}`).join('\n')}

For each task below, give a value between 0 and 1 for every axis: 0 means the axis is irrelevant to the task, 1 means the axis is central to it. Use the whole range and keep the ratings comparable across tasks. Judge only from the description.

Tasks:
${list}

Return a JSON object of this exact shape, with one entry per task, ids copied verbatim, and exactly ${SEMANTIC_AXES.length} numbers per task in the axis order above:
{"vectors": [{"id": "<task id>", "values": [<${SEMANTIC_AXES.length} numbers>]}]}`;
}

function validator(tasks) {
  const wanted = new Set(tasks.map((task) => task.id));
  return (value) => {
    if (!value || !Array.isArray(value.vectors)) throw new Error('missing "vectors" array');
    const out = new Map();
    for (const entry of value.vectors) {
      if (!entry || typeof entry.id !== 'string') throw new Error('an entry has no string id');
      if (!wanted.has(entry.id)) throw new Error(`unknown task id ${JSON.stringify(entry.id)}`);
      if (!Array.isArray(entry.values) || entry.values.length !== SEMANTIC_AXES.length) {
        throw new Error(`task ${entry.id} needs exactly ${SEMANTIC_AXES.length} values`);
      }
      const vector = entry.values.map((v) => {
        const n = Number(v);
        if (!Number.isFinite(n)) throw new Error(`task ${entry.id} has a non-numeric value`);
        return Math.max(0, Math.min(1, n));
      });
      out.set(entry.id, vector);
    }
    const missing = [...wanted].filter((id) => !out.has(id));
    if (missing.length > 0) throw new Error(`missing tasks: ${missing.join(', ')}`);
    return out;
  };
}

/** Returns one { id, vector } per task. */
export async function translate(tasks) {
  const vectors = await callModelJson(buildPrompt(tasks), {
    cacheKey: 'model1-translate',
    validate: validator(tasks),
  });
  return tasks.map((task) => ({ id: task.id, vector: vectors.get(task.id) }));
}
