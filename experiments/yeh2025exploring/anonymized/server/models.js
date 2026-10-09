// Model steps. Each function = one [model_n op] in the design, with its own prompt,
// built only from the representations in the preceding state. All go through callModel().
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { callModel } from './llm.js';

// The 16 named dimensions of the embedding space (r2, r12, r26, r34 …).
export const AXES = [
  'positive sentiment', 'emotional intensity', 'formality', 'concreteness',
  'linguistic complexity', 'humor', 'technology', 'nature & environment',
  'food & cooking', 'people & relationships', 'work & money', 'health & body',
  'travel & places', 'arts & culture', 'personal narrative', 'urgency & action',
];
const AXES_DOC = AXES.map((a, i) => `${i}. ${a}`).join('\n');

const CACHE = path.resolve('data/cache.json');
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* empty */ }
const saveCache = () => fs.writeFileSync(CACHE, JSON.stringify(cache));
const key = t => crypto.createHash('sha1').update(t.trim()).digest('hex');

const strList = (n) => v => {
  if (!Array.isArray(v)) throw new Error('expected array');
  const out = v.map(s => String(s).trim()).filter(Boolean);
  if (n && out.length < n) throw new Error(`expected ${n} items, got ${out.length}`);
  return n ? out.slice(0, n) : out;
};
const isVec = v => Array.isArray(v) && v.length === AXES.length && v.every(x => typeof x === 'number' && isFinite(x));

// ---------- model_1 translate: language* → numeric* ----------
async function embedBatch(texts) {
  const prompt = `You are a text embedding model. Score each text on each of these ${AXES.length} dimensions with a number from 0.0 (absent) to 1.0 (maximal):
${AXES_DOC}

Texts:
${texts.map((t, i) => `[${i}] ${t}`).join('\n')}

Return ONLY a JSON array with one array of ${AXES.length} numbers per text, in the same order. No prose.`;
  return callModel(prompt, v => {
    if (!Array.isArray(v) || v.length !== texts.length) throw new Error(`expected ${texts.length} vectors`);
    return v.map(row => { if (!isVec(row)) throw new Error(`each vector must have ${AXES.length} numbers`); return row.map(x => Math.min(1, Math.max(0, x))); });
  });
}
export async function embedTexts(texts, batch = 15) {
  const missing = [...new Set(texts.filter(t => !cache[key(t)]))];
  const chunks = [];
  for (let i = 0; i < missing.length; i += batch) chunks.push(missing.slice(i, i + batch));
  const results = await Promise.all(chunks.map(embedBatch));
  chunks.forEach((c, ci) => c.forEach((t, i) => (cache[key(t)] = results[ci][i])));
  if (missing.length) saveCache();
  return texts.map(t => cache[key(t)]);
}

// ---------- model_2 generate~: categorical* + language* → label language* ----------
export async function nameClusters(groups) {
  const prompt = `Below are clusters of short texts. Give each cluster a short descriptive name (2-5 words) that captures what its texts have in common.
${groups.map((g, i) => `Cluster ${i}:\n${g.slice(0, 12).map(t => `- ${t}`).join('\n')}`).join('\n\n')}

Return ONLY a JSON array of ${groups.length} strings, one name per cluster, in order.`;
  return callModel(prompt, strList(groups.length));
}

// ---------- model_4 generate~: features + top texts → feature labels ----------
export async function labelFeatures(featureTexts) {
  const prompt = `A sparse autoencoder learned features over text embeddings. For each feature you get the texts that activate it most strongly. Write a short label (2-5 words) describing the concept the feature detects. If a feature has no texts, label it "inactive".
${featureTexts.map((ts, i) => `Feature ${i}:\n${ts.length ? ts.map(t => `- ${t}`).join('\n') : '(no activating texts)'}`).join('\n\n')}

Return ONLY a JSON array of ${featureTexts.length} strings, in order.`;
  return callModel(prompt, strList(featureTexts.length));
}

// ---------- model_5 translate: numeric → language (embedding inversion) ----------
export async function invertEmbedding(vec) {
  const prompt = `You are an embedding inverter. The vector below gives scores (0-1) for a single short text on named dimensions. Write the one short text (1-3 sentences) whose scores would best match this vector. High scores must be clearly present, low scores absent.
${AXES.map((a, i) => `${a}: ${vec[i].toFixed(2)}`).join('\n')}

Return ONLY a JSON object {"text": "..."}.`;
  return callModel(prompt, v => { if (!v?.text) throw new Error('missing text'); return String(v.text).trim(); });
}
export const invertMany = vecs => Promise.all(vecs.map(invertEmbedding));

// ---------- model_6 modify~: language → language* (polish raw inversions) ----------
export async function polish(text, n = 3) {
  const prompt = `The following text was decoded from an embedding vector and may be awkward. Rewrite it into ${n} fluent, natural variants that keep its meaning, topic, tone and length.
Text: ${JSON.stringify(text)}

Return ONLY a JSON array of ${n} strings.`;
  return callModel(prompt, strList(n));
}
export async function polishEach(texts) {
  const prompt = `Each text below was decoded from an embedding vector and may be awkward. Rewrite each into one fluent, natural text that keeps its meaning, topic, tone and length.
${texts.map((t, i) => `[${i}] ${t}`).join('\n')}

Return ONLY a JSON array of ${texts.length} strings, in order.`;
  return callModel(prompt, strList(texts.length));
}

// ---------- model_6 generate~: language → language* (process 7) ----------
export async function suggestVariations(text, n = 4) {
  const prompt = `Write ${n} varied alternatives of the following text, each exploring a different direction (tone, perspective, detail, or topic shift).
Text: ${JSON.stringify(text)}

Return ONLY a JSON array of ${n} strings.`;
  return callModel(prompt, strList(n));
}
export async function rewrite(text, instruction, n) {
  n = Math.max(1, Math.min(10, Math.round(n)));
  const prompt = `Rewrite the text according to the instruction. Produce ${n} distinct versions.
Text: ${JSON.stringify(text)}
Instruction: ${JSON.stringify(instruction)}

Return ONLY a JSON array of ${n} strings.`;
  return callModel(prompt, strList(n));
}
