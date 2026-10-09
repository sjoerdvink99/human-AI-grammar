// P3 model_3 translate: dataset_inputs -> input_embeddings.
// No embedding API is available, so model_3 is a language model that projects each input onto a fixed
// set of semantic axes (0..1). A hashed bag-of-words vector is appended so near-duplicates also cluster.
import { callModel } from './model.js';

export const AXES = [
  'length and complexity', 'formality', 'positive sentiment', 'negative sentiment', 'technical or specialised content',
  'is a question or request', 'emotional intensity', 'business or professional topic', 'personal or everyday topic',
  'creative or open-ended', 'factual or informational', 'ambiguity or vagueness',
];

const BATCH = 15;

export function lexicalVector(text, dims = 16) {
  const v = new Array(dims).fill(0);
  for (const w of String(text).toLowerCase().match(/[a-z]{3,}/g) || []) {
    let h = 0; for (const ch of w) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
    v[h % dims] += 1;
  }
  const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
  return v.map((x) => (x / norm) * 0.5); // down-weighted relative to semantic axes
}

export async function embedInputs(inputs, onProgress = () => {}) {
  const result = {};
  for (let i = 0; i < inputs.length; i += BATCH) {
    const batch = inputs.slice(i, i + BATCH);
    const prompt = `Rate each text on each axis with a number between 0 and 1.\nAxes (in this order):\n${AXES.map((a, j) => `${j + 1}. ${a}`).join('\n')}\n\nTexts:\n${batch.map((b) => `[${b.id}] ${b.text.slice(0, 1500)}`).join('\n\n')}\n\nReturn one entry per text with its id and exactly ${AXES.length} values.`;
    let raw;
    try {
      raw = await callModel({
        role: 'embedder',
        system: 'You convert texts into numeric feature vectors. Respond only with the requested JSON.',
        prompt,
        schema: { type: 'object', title: 'embedding', properties: { vectors: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, values: { type: 'array', items: { type: 'number' } } }, required: ['id', 'values'] } } }, required: ['vectors'] },
      });
    } catch { raw = { vectors: [] }; }
    for (const b of batch) {
      const hit = (raw.vectors || []).find((x) => x.id === b.id || x.id === `[${b.id}]`);
      let sem = hit && Array.isArray(hit.values) ? hit.values.map(Number).slice(0, AXES.length) : null;
      if (!sem || sem.length !== AXES.length || sem.some((x) => !Number.isFinite(x))) sem = new Array(AXES.length).fill(0.5); // validation fallback
      result[b.id] = [...sem.map((x) => Math.max(0, Math.min(1, x))), ...lexicalVector(b.text)];
    }
    onProgress(Math.min(i + BATCH, inputs.length), inputs.length);
  }
  return result;
}
