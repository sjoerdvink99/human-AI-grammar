// Model steps. Every model call goes through callModel(), so the provider can be swapped here.
import { spawn } from 'node:child_process';
import { CLASSES, ComponentClass, FEATURE_NAMES, FeatureVector, MatchScores, ModelParams, TrainingRow, Box } from '../shared/types.js';
import { toCsv } from '../shared/csv.js';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);

/**
 * Provider boundary: run one prompt and return structured JSON matching `schema`.
 * Current provider: the local Claude Code CLI (`claude -p --output-format json --json-schema`),
 * started with CLAUDECODE removed from the environment and with all tools disabled.
 */
export async function callModel<T>(system: string, prompt: string, schema: object): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  return new Promise<T>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) throw new Error(envelope.result ?? 'model error');
        const value = envelope.structured_output ?? JSON.parse(stripFences(envelope.result));
        resolve(value as T);
      } catch (e) {
        reject(new Error(`Model call failed (exit ${code}): ${(e as Error).message} ${err.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

function stripFences(s: string): string {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  return (m ? m[1] : s).trim();
}

const vec = { type: 'array', items: { type: 'number' }, minItems: FEATURE_NAMES.length, maxItems: FEATURE_NAMES.length };
const perClass = (item: object) => ({
  type: 'object',
  properties: Object.fromEntries(CLASSES.map((c) => [c, item])),
  required: [...CLASSES],
  additionalProperties: false,
});

const FEATURE_GLOSSARY = `Features (one row per hand-drawn UI shape):
- aspect: log2(width / height) of the shape's bounding box
- fill: fraction of the bounding box covered by ink
- holes: number of enclosed regions in the outer stroke (a box = 1, a box with an X = 4)
- children: number of extra strokes grouped into the shape (e.g. a label squiggle inside a box)
- relW, relH: bounding box width / height relative to the 640x440 sketch`;

// ---------------------------------------------------------------- process 1, [model train] r1 -> r2
export async function trainModel(rows: TrainingRow[]): Promise<ModelParams> {
  const present = CLASSES.filter((c) => rows.some((r) => r.label === c));
  if (present.length < CLASSES.length)
    throw new Error(`Training data needs examples of every class; missing: ${CLASSES.filter((c) => !present.includes(c)).join(', ')}`);
  const system =
    'You are the training procedure of a Gaussian prototype classifier for hand-drawn UI sketch shapes. ' +
    'You fit parameters from a labelled table. Compute carefully; respond only with the requested JSON.';
  const prompt = `${FEATURE_GLOSSARY}

Fit, for each class label, the mean and the (population) standard deviation of each feature, in the feature order ${FEATURE_NAMES.join(', ')}. Use a minimum standard deviation of 0.05 for any feature so that no class has zero spread. Also give each class's prior = its share of the rows.

Training table (CSV):
${toCsv(rows)}`;
  const schema = {
    type: 'object',
    properties: { means: perClass(vec), stds: perClass(vec), priors: perClass({ type: 'number' }) },
    required: ['means', 'stds', 'priors'],
  };
  const out = await callModel<Pick<ModelParams, 'means' | 'stds' | 'priors'>>(system, prompt, schema);
  return validateParams({ ...out, classes: [...CLASSES], features: [...FEATURE_NAMES], trainedAt: new Date().toISOString(), rows: rows.length });
}

export function validateParams(p: ModelParams): ModelParams {
  for (const c of CLASSES) {
    const m = p.means?.[c];
    const s = p.stds?.[c];
    if (!Array.isArray(m) || !Array.isArray(s) || m.length !== FEATURE_NAMES.length || s.length !== FEATURE_NAMES.length)
      throw new Error(`Trained parameters malformed for class ${c}`);
    if (![...m, ...s].every(Number.isFinite)) throw new Error(`Non-finite parameter for class ${c}`);
    p.stds[c] = s.map((v) => Math.max(Math.abs(v), 0.05));
    p.priors[c] = Number.isFinite(p.priors?.[c]) && p.priors[c] > 0 ? p.priors[c] : 1 / CLASSES.length;
  }
  return p;
}

// ---------------------------------------------------------------- process 2, [model match] r2 + r9* + r10* -> r11*
export interface MatchInput {
  id: number;
  box: Box; // r10
  features: FeatureVector; // aggregated from r9
}

export async function matchElements(params: ModelParams, elements: MatchInput[]): Promise<MatchScores[]> {
  if (elements.length === 0) return [];
  const system =
    'You are the inference step of a Gaussian prototype classifier for hand-drawn UI sketch shapes. ' +
    'Given trained class parameters and feature vectors, you score how well each shape matches each class. ' +
    'Respond only with the requested JSON.';
  const prompt = `${FEATURE_GLOSSARY}

Trained parameters (feature order ${FEATURE_NAMES.join(', ')}):
${JSON.stringify({ means: params.means, stds: params.stds, priors: params.priors })}

For each element below, compare its features with each class's means, measuring distance in units of that class's standard deviations (a Gaussian likelihood times the prior). Return for every element a probability for every class (${CLASSES.join(', ')}), summing to 1. Use the element's box only as context; base the scores on the features.

Elements:
${elements.map((e) => JSON.stringify({ id: e.id, box: e.box, features: e.features })).join('\n')}`;
  const schema = {
    type: 'object',
    properties: {
      matches: {
        type: 'array',
        items: {
          type: 'object',
          properties: { id: { type: 'integer' }, scores: perClass({ type: 'number' }) },
          required: ['id', 'scores'],
        },
      },
    },
    required: ['matches'],
  };
  const out = await callModel<{ matches: { id: number; scores: Record<ComponentClass, number> }[] }>(system, prompt, schema);
  return validateMatches(out.matches, elements.map((e) => e.id));
}

/** Validate generative output: one entry per element, finite non-negative scores, normalized. */
export function validateMatches(raw: { id: number; scores: Record<ComponentClass, number> }[], ids: number[]): MatchScores[] {
  return ids.map((id) => {
    const m = raw.find((r) => r.id === id);
    if (!m) throw new Error(`Model returned no scores for element ${id}`);
    const vals = CLASSES.map((c) => Math.max(0, Number(m.scores?.[c]) || 0));
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum <= 0) throw new Error(`Model returned all-zero scores for element ${id}`);
    return {
      elementId: id,
      scores: Object.fromEntries(CLASSES.map((c, i) => [c, vals[i] / sum])) as Record<ComponentClass, number>,
    };
  });
}
