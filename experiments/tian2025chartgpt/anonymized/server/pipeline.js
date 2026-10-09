// model_1 select / expand (P1, P3) and tool_2 select (P1).
import { compile } from 'vega-lite';
import { callModel, MODEL_1 } from './model.js';
import { metadataSummary } from './data.js';
import { STEPS, STEP_SCHEMAS, COUNT_FIELD, validateStep, validateSteps, nextStep, stepsKey } from './steps.js';
import { retrieve, loadModel } from './fewshot.js';
import { composeSpec } from './compose.js';

export const MAX_CANDIDATES = 6;

const SYSTEM_MODEL_1 = `You are model_1, a chart-construction model. You build a chart for a data table one step at a time.
A chart is a step record with these steps, always in this order:
1. columns   - the table columns the chart needs (1-4 exact column names).
2. filters   - row filters [{field, op, value}], op one of == != > >= < <= oneOf. Use [] when the request implies no filter.
3. aggregate - {op, field}: op one of none count sum mean median min max. field is the quantitative selected column being aggregated (null for none/count). Non-aggregated encoded columns act as group-by keys.
4. mark      - one of bar line point area arc rect tick.
5. encoding  - map channels x y color size theta column to selected column names (or null). With aggregate op "count" you may use the pseudo-column "${COUNT_FIELD}" for the count. arc needs theta. line/area need x and y.
6. sort      - {channel: x|y|none, order: ascending|descending}: channel is the axis whose values determine the order (e.g. "y" + descending = tallest bars first).
Only use column names that exist. Keep the chart faithful to the user's request. Reply only with the JSON requested.`;

const STEP_GUIDE = {
  columns: 'Choose the columns the request is about. Offer alternative interpretations when the request is ambiguous.',
  filters: 'Add filters only for constraints stated or clearly implied in the request (specific categories, ranges, years). Values must match the data (see examples/ranges).',
  aggregate: 'Decide whether to aggregate. Totals -> sum, averages -> mean, "how many" -> count, raw relationships -> none.',
  mark: 'Pick a mark that fits the data types: comparisons of categories -> bar, trends over time -> line/area, relationships between two numbers -> point, part-to-whole -> arc, two categories + value -> rect.',
  encoding: 'Assign the selected columns (and only those) to channels so the chart answers the request.',
  sort: 'Sort categorical bar charts by value when ranking is implied; otherwise use channel "none".',
};

function examplesBlock(step, query, meta) {
  const ex = retrieve(loadModel(), step, query, meta.columns.map((c) => c.name));
  if (!ex.length) return '';
  return `\nWorked examples from training (request -> ${step}):\n` +
    ex.map((e) => `- request: "${e.query}"\n  previous steps: ${JSON.stringify(e.prefix)}\n  ${step}: ${JSON.stringify(e.target)}`).join('\n') + '\n';
}

/** model_1 select: r1 + r2 + r3 + r4 -> r5_1* (column selections). */
export async function model1Select({ meta, query }) {
  const out = await callModel({
    model: MODEL_1,
    system: SYSTEM_MODEL_1,
    schema: {
      type: 'object', additionalProperties: false, required: ['candidates'],
      properties: { candidates: { type: 'array', minItems: 1, maxItems: 3, items: STEP_SCHEMAS.columns } },
    },
    prompt: `Table "${meta.name}" (${meta.rowCount} rows). Columns:\n${metadataSummary(meta)}\n` +
      examplesBlock('columns', query, meta) +
      `\nUser request: "${query}"\n\nStep 1 (columns). ${STEP_GUIDE.columns}\nReturn {"candidates": [...]} with 1-3 distinct column lists, best first.`,
  });
  const seen = new Set();
  const candidates = [];
  for (const cols of out.candidates || []) {
    const steps = { columns: cols };
    const k = stepsKey(steps);
    if (seen.has(k) || validateStep('columns', cols, {}, meta).length) continue;
    seen.add(k);
    candidates.push({ id: `c${candidates.length + 1}`, steps });
  }
  if (!candidates.length) throw new Error('model_1 returned no valid column selection');
  return candidates;
}

/**
 * model_1 expand: r5_k* -> r5_{k+1}* (P1) or r14/r15_k -> r15_{k+1} (P3).
 * Adds the next step to every candidate. Each candidate may branch into up to `maxOptions` options.
 */
export async function model1Expand({ meta, query, candidates, maxOptions = 2 }) {
  const step = nextStep(candidates[0].steps);
  if (!step) return candidates;
  if (candidates.some((c) => nextStep(c.steps) !== step)) throw new Error('candidates are at different steps');
  const out = await callModel({
    model: MODEL_1,
    system: SYSTEM_MODEL_1,
    schema: {
      type: 'object', additionalProperties: false, required: ['results'],
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false, required: ['candidate', 'options'],
            properties: { candidate: { type: 'integer' }, options: { type: 'array', minItems: 1, maxItems: maxOptions, items: STEP_SCHEMAS[step] } },
          },
        },
      },
    },
    prompt: `Table "${meta.name}" (${meta.rowCount} rows). Columns:\n${metadataSummary(meta)}\n` +
      examplesBlock(step, query, meta) +
      `\nUser request: "${query}"\n\nPartial charts so far:\n` +
      candidates.map((c, i) => `candidate ${i}: ${JSON.stringify(c.steps)}`).join('\n') +
      `\n\nStep ${STEPS.indexOf(step) + 1} (${step}). ${STEP_GUIDE[step]}\n` +
      `For every candidate give 1-${maxOptions} options for "${step}", best first (only give a second option if it is a genuinely different, sensible reading). ` +
      `Return {"results": [{"candidate": <index>, "options": [...]}]}.`,
  });

  const next = [];
  const seen = new Set();
  for (const r of out.results || []) {
    const parent = candidates[r.candidate];
    if (!parent) continue;
    for (const value of (r.options || []).slice(0, maxOptions)) {
      const steps = { ...parent.steps, [step]: normalize(step, value) };
      if (validateStep(step, steps[step], parent.steps, meta).length) continue;
      const k = stepsKey(steps);
      if (seen.has(k)) continue;
      seen.add(k);
      next.push({ id: `${parent.id}.${next.filter((n) => n.id.startsWith(parent.id + '.')).length + 1}`, steps });
    }
  }
  // Keep at most MAX_CANDIDATES, interleaving parents so each reading survives.
  const byParent = candidates.map((c) => next.filter((n) => n.id.startsWith(c.id + '.')));
  const kept = [];
  for (let i = 0; kept.length < MAX_CANDIDATES && byParent.some((l) => l[i]); i++) {
    for (const l of byParent) if (l[i] && kept.length < MAX_CANDIDATES) kept.push(l[i]);
  }
  if (!kept.length) throw new Error(`model_1 produced no valid "${step}" step`);
  return kept;
}

function normalize(step, value) {
  if (step === 'encoding') return Object.fromEntries(Object.entries(value || {}).filter(([, f]) => f));
  if (step === 'aggregate' && (value.op === 'none' || value.op === 'count')) return { op: value.op, field: null };
  return value;
}

/** tool_2 select: r5_6* -> r6_1*. Keep complete, valid, compilable, distinct charts. */
export function selectValid(candidates, meta) {
  const kept = [];
  const seen = new Set();
  for (const c of candidates) {
    if (nextStep(c.steps)) continue;
    if (validateSteps(c.steps, meta).length) continue;
    try { compile(composeSpec(c.steps, meta)); } catch { continue; }
    const k = JSON.stringify(composeSpec(c.steps, meta));
    if (seen.has(k)) continue;
    seen.add(k);
    kept.push(c);
  }
  return kept;
}
