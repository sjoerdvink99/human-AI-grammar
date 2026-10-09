// r2 / r28: the "weights" of model_1.
// The Claude CLI cannot be fine-tuned, so model_1 train (P6) fits a TF-IDF retrieval index over
// training pairs (numeric: idf weights + sparse vectors). model_1 select/expand retrieve the nearest
// pairs for the current step and put them in the prompt as worked examples.
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve('data/model');
const R2 = path.join(DIR, 'r2.json');
const R28 = path.join(DIR, 'base.json');

export function tokenize(text) {
  return String(text).toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length > 1);
}

function tf(tokens) {
  const m = {};
  for (const t of tokens) m[t] = (m[t] || 0) + 1;
  return m;
}

function vectorize(tokens, idf) {
  const v = {};
  let norm = 0;
  for (const [t, c] of Object.entries(tf(tokens))) {
    const w = c * (idf[t] ?? 0);
    if (w) { v[t] = w; norm += w * w; }
  }
  norm = Math.sqrt(norm) || 1;
  for (const t in v) v[t] = +(v[t] / norm).toFixed(5);
  return v;
}

const exampleText = (ex) => `${ex.query} ${(ex.columnNames || []).join(' ')}`;

export function loadBase() {
  return JSON.parse(fs.readFileSync(R28, 'utf8'));
}

export function loadModel() {
  if (!fs.existsSync(R2)) fs.writeFileSync(R2, fs.readFileSync(R28));
  return JSON.parse(fs.readFileSync(R2, 'utf8'));
}

/**
 * model_1 train: r28 (base) + r31 (selected pairs) -> r2.
 * @param {object[]} pairs  r31 items: {step, query, columnNames, prompt, target}
 */
export function trainModel1(pairs, base = loadBase()) {
  const examples = [...(base.examples || []), ...pairs].map(({ vec, ...ex }) => ex);
  const docs = examples.map((ex) => new Set(tokenize(exampleText(ex))));
  const df = {};
  for (const d of docs) for (const t of d) df[t] = (df[t] || 0) + 1;
  const N = examples.length || 1;
  const idf = Object.fromEntries(Object.entries(df).map(([t, n]) => [t, +Math.log((N + 1) / (n + 1) + 1).toFixed(5)]));
  const trained = examples.map((ex) => ({ ...ex, vec: vectorize(tokenize(exampleText(ex)), idf) }));
  const perStep = {};
  for (const ex of trained) perStep[ex.step] = (perStep[ex.step] || 0) + 1;
  const model = {
    version: `trained-${new Date().toISOString()}`,
    base: base.version,
    trainedAt: new Date().toISOString(),
    vocabulary: Object.keys(idf).length,
    perStep,
    idf,
    examples: trained,
  };
  fs.writeFileSync(R2, JSON.stringify(model));
  return model;
}

/** Nearest training examples for a step (used inside model_1 prompts). */
export function retrieve(model, step, query, columnNames, k = 3) {
  const pool = (model.examples || []).filter((e) => e.step === step);
  if (!pool.length) return [];
  const q = vectorize(tokenize(`${query} ${columnNames.join(' ')}`), model.idf || {});
  return pool
    .map((e) => ({ e, s: Object.entries(q).reduce((a, [t, w]) => a + w * (e.vec?.[t] || 0), 0) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .filter((x) => x.s > 0)
    .map((x) => x.e);
}

export function modelSummary(model) {
  return { version: model.version, base: model.base, trainedAt: model.trainedAt || null, vocabulary: model.vocabulary || 0, examples: (model.examples || []).length, perStep: model.perStep || {} };
}
