// Processes 5, 6, 7: tool_5 vector arithmetic, tool_4 endpoint matching and model_6 prompts.
import { z } from 'zod';
import { callModel } from './llm.js';
import { normalize } from './embed.js';
import { state } from './state.js';

// ---------- tool_5 ----------
/** tool_5 modify: shift the embedding along chosen concept directions. */
export function steer(embedding: number[], settings: { id: number; weight: number }[]): number[] {
  const out = embedding.slice();
  for (const s of settings) {
    const k = state.concepts.findIndex((c) => c.id === s.id);
    if (k < 0) throw new Error(`Unknown concept ${s.id}`);
    const v = state.conceptVectors[k];
    const amount = s.weight * state.concepts[k].steerScale;
    for (let i = 0; i < out.length; i++) out[i] += amount * v[i];
  }
  return normalize(out);
}

/** tool_5 interpolate: spherical interpolation, `count` points strictly between a and b. */
export function interpolate(a: number[], b: number[], count: number): number[][] {
  const dot = Math.max(-1, Math.min(1, a.reduce((s, x, i) => s + x * b[i], 0)));
  const omega = Math.acos(dot);
  return Array.from({ length: count }, (_, k) => {
    const t = (k + 1) / (count + 1);
    if (omega < 1e-6) return a.slice();
    const wa = Math.sin((1 - t) * omega) / Math.sin(omega), wb = Math.sin(t * omega) / Math.sin(omega);
    return normalize(a.map((x, i) => wa * x + wb * b[i]));
  });
}

// ---------- tool_4 (process 6) ----------
/** tool_4 match: dataset sentences nearest to the drawn target point in the projected space. */
export function nearbyEndpoints(target: { x: number; y: number }, excludeId: number | null, n = 6) {
  return state.dataset
    .map((s, i) => ({ id: s.id, text: s.text, d: Math.hypot(state.positions[i][0] - target.x, state.positions[i][1] - target.y) }))
    .filter((s) => s.id !== excludeId)
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

// ---------- model_6 ----------
const sentenceList = (n: number) => z.object({ sentences: z.array(z.string().trim().min(2).max(500)).length(n) });

function dedupe(xs: string[]): string[] {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = x.toLowerCase().trim(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** model_6 modify~ (process 5): correct the decoded sentence and add variations up to `count`. */
export async function fixAndVary(inverted: string, count: number): Promise<string[]> {
  const res = await callModel({
    label: 'model_6 fix+vary',
    system:
      'You post-edit sentences decoded from sentence embeddings, which are often ungrammatical or garbled. ' +
      'First output the decoded sentence with grammar, spelling and fluency corrected while preserving its meaning, tone and content as closely as possible. ' +
      'Then output variations: different wordings of the same corrected sentence that keep its meaning, tone and topic. ' +
      'Output {"sentences": [corrected, variation1, ...]}.',
    prompt: `Decoded sentence: ${inverted}\n\nReturn exactly ${count} sentences in total (1 corrected + ${count - 1} variations).`,
    schema: sentenceList(count),
  });
  return dedupe(res.sentences);
}

/** model_6 modify~ (process 6): grammar-correct each decoded interpolation sentence. */
export async function fixGrammar(sentences: string[]): Promise<string[]> {
  const res = await callModel({
    label: 'model_6 fix grammar',
    system:
      'You post-edit sentences decoded from sentence embeddings. Correct grammar, spelling and fluency of each sentence independently, ' +
      'changing its meaning, tone and content as little as possible. Keep the order. Output {"sentences": [...]}.',
    prompt: sentences.map((s, i) => `${i + 1}. ${s}`).join('\n'),
    schema: sentenceList(sentences.length),
  });
  return res.sentences;
}

/** model_6 generate~ (process 7, step 1): contextual prompt ideas for the selected sentence. */
export async function promptIdeas(sentence: string): Promise<string[]> {
  const res = await callModel({
    label: 'model_6 prompt ideas',
    system:
      'You help a practitioner augment a text dataset. Given one sentence from the dataset, suggest short, specific instructions ' +
      '(imperative, max 12 words each) for generating useful, diverse variations of it — e.g. changing sentiment, perspective, detail, formality, ' +
      'length, or swapping the specific entity — tailored to this sentence. Output {"ideas": [...]} with 6 ideas.',
    prompt: `Sentence: ${sentence}`,
    schema: z.object({ ideas: z.array(z.string().trim().min(3).max(120)).min(3).max(8) }),
  });
  return res.ideas;
}

/** model_6 generate~ (process 7, step 2): sentence variations following the instruction. */
export async function llmGenerate(sentence: string, instruction: string, count: number): Promise<string[]> {
  const res = await callModel({
    label: 'model_6 generate',
    system:
      'You generate new sentences for a text dataset by varying a source sentence according to an instruction. ' +
      'Each output is one standalone sentence in the style of a dataset entry, distinct from the others and from the source. ' +
      'Output {"sentences": [...]}.',
    prompt: `Source sentence: ${sentence}\nInstruction: ${instruction}\n\nReturn exactly ${count} sentences.`,
    schema: sentenceList(count),
  });
  return dedupe(res.sentences).filter((s) => s.trim().toLowerCase() !== sentence.trim().toLowerCase());
}
