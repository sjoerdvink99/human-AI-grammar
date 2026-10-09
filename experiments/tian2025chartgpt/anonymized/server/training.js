// P5 (training-data generation with model_2) and P6 (training model_1).
import fs from 'node:fs';
import path from 'node:path';
import { callModel, MODEL_2 } from './model.js';
import { loadTable, extractMetadata, metadataSummary } from './data.js';
import { STEPS, validateSteps } from './steps.js';
import { trainModel1 } from './fewshot.js';

const SEEDS = path.resolve('data/seed_pool.json');
const R26 = path.resolve('data/train/r26.json');
const R27 = path.resolve('data/train_config.json');

export const DEFAULT_INSTRUCTION =
  'For each chart, write 3 different natural-language requests that a data analyst could type to get exactly this chart. ' +
  'Vary the phrasing: one short and casual, one precise, one that states the analytic goal without naming the chart type. ' +
  'Mention filters explicitly. Do not mention internal names like "__count".';

/** r17*: the seed pool of chart records. */
export function loadSeeds() {
  return JSON.parse(fs.readFileSync(SEEDS, 'utf8'));
}

const SYSTEM_MODEL_2 = `You are model_2, a training-data generator. You are given chart step records for data tables and an instruction from a developer.
You write natural-language requests that a user would type to obtain each chart. Requests must be answerable by the given chart and consistent with its filters, aggregation, and encodings. Reply only with the JSON requested.`;

/** model_2 generate~: r18* + r19 -> r20* (and r18* + r19_2 -> r22*). */
export async function model2Generate({ seedIds, instruction, round = 1 }) {
  const seeds = loadSeeds().filter((s) => seedIds.includes(s.id));
  if (!seeds.length) throw new Error('select at least one seed chart');
  if (!String(instruction || '').trim()) throw new Error('instruction is empty');
  const blocks = seeds.map((s) => {
    const meta = extractMetadata(loadTable(s.table));
    return `Chart ${s.id} on table "${meta.name}". Columns:\n${metadataSummary(meta)}\nSteps: ${JSON.stringify(s.steps)}`;
  });
  const out = await callModel({
    model: MODEL_2,
    system: SYSTEM_MODEL_2,
    schema: {
      type: 'object', additionalProperties: false, required: ['items'],
      properties: {
        items: {
          type: 'array',
          items: { type: 'object', additionalProperties: false, required: ['chart', 'query'], properties: { chart: { type: 'string' }, query: { type: 'string' } } },
        },
      },
    },
    prompt: `${blocks.join('\n\n')}\n\nDeveloper instruction:\n${instruction}\n\nReturn {"items": [{"chart": <chart id>, "query": <request>}, ...]}.`,
  });
  const byId = new Map(seeds.map((s) => [s.id, s]));
  return (out.items || [])
    .filter((it) => byId.has(it.chart) && String(it.query).trim().length > 3)
    .map((it, i) => ({ id: `g${round}-${i + 1}`, seedId: it.chart, table: byId.get(it.chart).table, query: String(it.query).trim(), steps: byId.get(it.chart).steps, round }));
}

/** tool_1 compose: r20* + r22* -> r23* (union, duplicates by normalized query removed). */
export function mergeGenerated(a = [], b = []) {
  const seen = new Set();
  const out = [];
  for (const it of [...a, ...b]) {
    const k = `${it.seedId}|${it.query.toLowerCase().replace(/\W+/g, ' ').trim()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

export function loadTrainingSet() {
  return fs.existsSync(R26) ? JSON.parse(fs.readFileSync(R26, 'utf8')) : [];
}

/** tool_1 compose: r18* + r25* -> r26* (training records, appended to the stored set). */
export function composeTrainingSet(accepted) {
  const seeds = new Map(loadSeeds().map((s) => [s.id, s]));
  const existing = loadTrainingSet();
  const keys = new Set(existing.map((r) => `${r.table}|${r.query}`));
  for (const it of accepted) {
    const seed = seeds.get(it.seedId);
    if (!seed) continue;
    const rec = { id: `t${existing.length + 1}`, query: it.query, table: seed.table, steps: seed.steps, source: it.seedId };
    if (keys.has(`${rec.table}|${rec.query}`)) continue;
    keys.add(`${rec.table}|${rec.query}`);
    existing.push(rec);
  }
  fs.mkdirSync(path.dirname(R26), { recursive: true });
  fs.writeFileSync(R26, JSON.stringify(existing, null, 1));
  return existing;
}

export function loadConfig() {
  return fs.readFileSync(R27, 'utf8');
}

export function saveConfig(text) {
  parseConfig(text);
  fs.writeFileSync(R27, text);
}

export function parseConfig(text) {
  let c;
  try { c = JSON.parse(text); } catch (e) { throw new Error(`config is not valid JSON: ${e.message}`); }
  if (!Array.isArray(c.steps) || c.steps.some((s) => !STEPS.includes(s))) throw new Error(`config.steps must be a subset of ${STEPS.join(', ')}`);
  for (const k of ['min_query_words', 'max_pairs_per_step', 'holdout_fraction', 'seed']) if (typeof c[k] !== 'number') throw new Error(`config.${k} must be a number`);
  return c;
}

/** tool_1 extract: r26* + r27 -> r29* (one example per record per step: prefix -> next step). */
export function extractStepExamples(records) {
  const out = [];
  for (const r of records) {
    let meta;
    try { meta = extractMetadata(loadTable(r.table)); } catch { continue; }
    if (validateSteps(r.steps, meta).length) continue;
    STEPS.forEach((step, i) => {
      if (!(step in r.steps)) return;
      out.push({ recordId: r.id, table: r.table, query: r.query, columnNames: meta.columns.map((c) => c.name), step, prefix: Object.fromEntries(STEPS.slice(0, i).map((s) => [s, r.steps[s]])), target: r.steps[step] });
    });
  }
  return out;
}

/** tool_1 compose: r29* -> r30* (prompt/target text pairs). */
export function composePairs(examples) {
  return examples.map((e) => ({ ...e, prompt: `request: ${e.query}\ncolumns: ${e.columnNames.join(', ')}\nprevious: ${JSON.stringify(e.prefix)}\nnext step: ${e.step}`, completion: JSON.stringify(e.target) }));
}

/** tool_1 select: r30* -> r31* (filter and split by config; returns the training split). */
export function selectPairs(pairs, config) {
  let s = config.seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const holdoutRecords = new Set();
  const recordIds = [...new Set(pairs.map((p) => p.recordId))];
  for (const id of recordIds) if (rand() < config.holdout_fraction) holdoutRecords.add(id);
  const perStep = {};
  const train = [];
  for (const p of pairs) {
    if (!config.steps.includes(p.step)) continue;
    if (p.query.split(/\s+/).length < config.min_query_words) continue;
    if (holdoutRecords.has(p.recordId)) continue;
    perStep[p.step] = (perStep[p.step] || 0) + 1;
    if (perStep[p.step] > config.max_pairs_per_step) continue;
    train.push(p);
  }
  return { train, holdoutRecords: holdoutRecords.size };
}

/** P6 end to end: r26* + r27 + r28 -> r29* -> r30* -> r31* -> r2. */
export function runTraining() {
  const config = parseConfig(loadConfig());
  const r26 = loadTrainingSet();
  if (!r26.length) throw new Error('the training set (r26) is empty; build it in "Generate training data" first');
  const r29 = extractStepExamples(r26);
  const r30 = composePairs(r29);
  const { train: r31, holdoutRecords } = selectPairs(r30, config);
  const r2 = trainModel1(r31.map(({ step, query, columnNames, prefix, target, prompt, completion }) => ({ step, query, columnNames, prefix, target, prompt, completion })));
  return { counts: { r26: r26.length, r29: r29.length, r30: r30.length, r31: r31.length, holdoutRecords }, model: r2 };
}
