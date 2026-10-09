// model_2 translate (P3): r9 passage + r2 documents* -> r10 passage vector + r11 document vectors*.
// No embedding endpoint is available through the CLI, so model_2 is configured as a
// "facet encoder": it maps each text onto a fixed list of content facets (0..1).
// Replace embedTexts() with a real embedding model to swap the encoder.
import { callModel } from './model.js';

export const FACETS = [
  'proposes a new method or system', 'theoretical or formal contribution', 'empirical evaluation',
  'controlled user study', 'qualitative or interview study', 'new dataset or benchmark',
  'machine learning models', 'large language models', 'visualization', 'human-computer interaction',
  'healthcare or medicine', 'education', 'software engineering', 'security or privacy',
  'social or ethical implications', 'quantitative statistics', 'scalability or performance',
  'reproducibility and openness', 'limitations acknowledged', 'comparison to prior work',
  'real-world deployment', 'collaboration between people', 'accessibility', 'design guidelines',
];

const cache = new Map(); // text -> vector, so r11 is not recomputed for unchanged documents

export async function embedTexts(texts) {
  const missing = [...new Set(texts.filter((t) => !cache.has(t)))];
  if (missing.length) {
    const system =
      'You are a text encoder. For each text, output a vector of numbers between 0 and 1, one per ' +
      'facet in the given order, saying how strongly the text is about that facet. Output only numbers.';
    const prompt = [
      'Facets (in order):', ...FACETS.map((f, i) => `${i + 1}. ${f}`), '',
      ...missing.map((t, i) => `### Text ${i}\n${t.slice(0, 4000)}`), '',
      `Return exactly ${missing.length} vectors, each with exactly ${FACETS.length} numbers, in text order.`,
    ].join('\n');
    const schema = {
      type: 'object',
      properties: { vectors: { type: 'array', items: { type: 'array', items: { type: 'number' } } } },
      required: ['vectors'],
    };
    const out = await callModel({ role: 'model_2', system, prompt, schema });
    if (!Array.isArray(out.vectors) || out.vectors.length !== missing.length) {
      throw new Error('Encoder returned the wrong number of vectors');
    }
    out.vectors.forEach((v, i) => {
      if (!Array.isArray(v) || v.length !== FACETS.length) throw new Error('Encoder returned a malformed vector');
      cache.set(missing[i], v.map((x) => Math.min(1, Math.max(0, Number(x) || 0))));
    });
  }
  return texts.map((t) => cache.get(t));
}
