// model_1 translate and model_2 translate: text rows (r4) -> numeric vectors (r5, r6).
// Each model role has its own prompt, axis set and model configuration.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { callModel, parseJsonReply } from './llm.js';

export const MODEL_1 = {
  key: 'model_1',
  label: 'Space A — style & stance (model_1)',
  model: process.env.MODEL_1 || 'sonnet',
  axes: ['positive sentiment', 'negative sentiment', 'formality', 'technical depth', 'abstractness',
    'emotional intensity', 'subjectivity', 'urgency', 'humor', 'certainty'],
};
export const MODEL_2 = {
  key: 'model_2',
  label: 'Space B — topic (model_2)',
  model: process.env.MODEL_2 || 'haiku',
  axes: ['science', 'technology', 'health', 'politics & society', 'business & money',
    'arts & culture', 'sports', 'food', 'nature & environment', 'everyday personal life'],
};

const BATCH = 15;
const CACHE_DIR = path.resolve('.cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

function cachePath(cfg) { return path.join(CACHE_DIR, `${cfg.key}-${cfg.model}.json`); }
function loadCache(cfg) { try { return JSON.parse(fs.readFileSync(cachePath(cfg), 'utf8')); } catch { return {}; } }
function saveCache(cfg, c) { fs.writeFileSync(cachePath(cfg), JSON.stringify(c)); }
const hash = s => crypto.createHash('sha1').update(s).digest('hex');

function buildPrompt(cfg, texts) {
  return `You are a text scoring model used as an embedding function.
For each numbered text, score it on each of these ${cfg.axes.length} axes, in this exact order, with a number from 0 to 1 (0 = absent, 1 = maximal):
${cfg.axes.map((a, i) => `${i + 1}. ${a}`).join('\n')}

Texts:
${texts.map((t, i) => `[${i}] ${t}`).join('\n')}

Reply with JSON only, no prose: {"vectors": [[...${cfg.axes.length} numbers for text 0...], [...for text 1...], ...]} with exactly ${texts.length} vectors.`;
}

/** Validate and clamp: exactly n vectors of axes.length numbers in [0,1]. */
export function validateVectors(obj, n, dims) {
  const v = obj?.vectors;
  if (!Array.isArray(v) || v.length !== n) throw new Error(`expected ${n} vectors, got ${v?.length}`);
  return v.map(row => {
    if (!Array.isArray(row) || row.length !== dims) throw new Error(`expected ${dims} dimensions`);
    return row.map(x => {
      const num = Number(x);
      if (!Number.isFinite(num)) throw new Error('non-numeric score');
      return Math.min(1, Math.max(0, num));
    });
  });
}

async function translateBatch(cfg, texts) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const reply = await callModel({ prompt: buildPrompt(cfg, texts), model: cfg.model });
      return validateVectors(parseJsonReply(reply), texts.length, cfg.axes.length);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

/** Translate texts to vectors with one model role, using a disk cache. */
async function translate(cfg, texts, onProgress = () => {}) {
  const cache = loadCache(cfg);
  const missing = [...new Set(texts.filter(t => !cache[hash(t)]))];
  const batches = [];
  for (let i = 0; i < missing.length; i += BATCH) batches.push(missing.slice(i, i + BATCH));
  let done = 0;
  onProgress(done, batches.length);
  await Promise.all(batches.map(async b => {
    const vecs = await translateBatch(cfg, b);
    b.forEach((t, i) => (cache[hash(t)] = vecs[i]));
    saveCache(cfg, cache);
    onProgress(++done, batches.length);
  }));
  return texts.map(t => cache[hash(t)]);
}

export const model1Translate = (texts, p) => translate(MODEL_1, texts, p);
export const model2Translate = (texts, p) => translate(MODEL_2, texts, p);
