// Model prompts (one per design operation) and composite tool steps.
import { asIndexedLabels, asStringArray, callLLMJson } from './llm.ts';
import { embed } from './embed.ts';
import { cosine, normalize, slerp, topK } from './vec.ts';

const JSON_ONLY = 'You are a component inside a data-exploration application. Reply with ONLY a JSON value, no prose and no code fences. Never use tools.';

const sample = <T,>(xs: T[], n: number) => {
  if (xs.length <= n) return xs;
  const step = xs.length / n;
  return Array.from({ length: n }, (_, i) => xs[Math.floor(i * step)]);
};

// ---- process 2: model_2 generate~ (cluster ids + member sentences -> category labels)
export async function labelClusters(dataset: string[], clusterIds: number[], k: number): Promise<string[]> {
  const groups = Array.from({ length: k }, (_, j) => sample(dataset.filter((_, i) => clusterIds[i] === j), 12));
  const prompt = `Below are ${k} clusters of sentences from one dataset. Give each cluster a short category label (2–5 words) that says what its sentences have in common and distinguishes it from the other clusters.\n\n` +
    groups.map((g, j) => `Cluster ${j}:\n${g.map((s) => `- ${s}`).join('\n')}`).join('\n\n') +
    `\n\nReply with a JSON object mapping every cluster number ("0" to "${k - 1}") to its label.`;
  return callLLMJson({ role: 'model_2 generate', system: JSON_ONLY, prompt }, (v) => asIndexedLabels(v, k));
}

// ---- process 4: model_4 generate~ (concept examples -> concept labels)
export async function labelConcepts(examples: string[][]): Promise<string[]> {
  const n = examples.length;
  const prompt = `A sparse autoencoder was trained on sentence embeddings. Each feature below is shown with the sentences that activate it most strongly. For each feature, write a short label (2–5 words) naming the concept the sentences share (a topic, tone, style, grammatical form, sentiment…). Make labels specific enough to tell features apart.\n\n` +
    examples.map((ex, j) => `Feature ${j}:\n${ex.map((s) => `- ${s}`).join('\n')}`).join('\n\n') +
    `\n\nReply with a JSON object mapping every feature number ("0" to "${n - 1}") to its label.`;
  return callLLMJson({ role: 'model_4 generate', system: JSON_ONLY, prompt }, (v) => asIndexedLabels(v, n));
}

// ---- tool_5 modify: steer an embedding along concept vectors
export function steer(embedding: number[], concepts: number[][], settings: { id: number; strength: number }[]): number[] {
  const out = [...embedding];
  for (const s of settings) {
    const c = concepts[s.id];
    if (!c) continue;
    for (let j = 0; j < out.length; j++) out[j] += s.strength * c[j];
  }
  return normalize(out);
}

// ---- tool_5 interpolate
export function slerpSteps(a: number[], b: number[], count: number): number[][] {
  return Array.from({ length: count }, (_, i) => slerp(a, b, (i + 1) / (count + 1)));
}

// ---- model_5 translate: embedding inversion.
// The language model cannot read vectors, so each target vector is rendered as the corpus
// sentences nearest to it with their cosine similarities. Candidates are embedded again and
// the closest one to the target is kept; a second round lets the model correct itself.
export interface Inversion { text: string; similarity: number }

export type DescribeVector = (v: number[]) => { label: string; activation: number }[];

export async function invert(
  targets: number[][], pool: { texts: string[]; vectors: number[][] }, describe?: DescribeVector, rounds = 2,
): Promise<Inversion[]> {
  const n = targets.length;
  const neigh = targets.map((t) => topK(t, pool.vectors, 8).map((h) => ({ text: pool.texts[h.index], score: h.score })));
  let best: Inversion[] = targets.map(() => ({ text: '', similarity: -1 }));
  for (let round = 0; round < rounds; round++) {
    const blocks = targets.map((_, i) => {
      const lines = neigh[i].map((h) => `  (${h.score.toFixed(3)}) ${h.text}`).join('\n');
      const feats = describe?.(targets[i]).filter((f) => f.activation > 0).slice(0, 6) ?? [];
      const featLine = feats.length ? `\n  concepts active in the target (strength): ${feats.map((f) => `${f.label} (${f.activation.toFixed(2)})`).join('; ')}` : '';
      const prev = best[i].text ? `\n  previous attempt (${best[i].similarity.toFixed(3)}): ${best[i].text}` : '';
      return `Target ${i}: nearest known sentences with cosine similarity to the target\n${lines}${featLine}${prev}`;
    }).join('\n\n');
    const prompt = `You invert sentence embeddings. Each target is a point in a sentence-embedding space, described by the known sentences closest to it and their cosine similarity. Write sentences whose embedding would land as close as possible to each target: combine the content, topic, tone and form of the neighbours in proportion to their similarity, and express every listed active concept in proportion to its strength (concepts the neighbours lack must still appear). Higher similarity means the target is closer to that sentence. Do not copy a neighbour verbatim unless its similarity is above 0.97.` +
      (round > 0 ? ' A previous attempt and its achieved similarity are given; write candidates that would score higher.' : '') +
      `\n\n${blocks}\n\nReply with a JSON array of exactly ${n} arrays, one per target in order; each inner array holds 3 candidate sentences.`;
    const cands = await callLLMJson({ role: 'model_5 translate', system: JSON_ONLY, prompt }, (v) => {
      if (!Array.isArray(v) || v.length !== n) throw new Error(`expected ${n} arrays`);
      return v.map((x) => asStringArray(Array.isArray(x) ? x : [x]));
    });
    const flat = cands.flat();
    const vecs = await embed(flat);
    let o = 0;
    cands.forEach((cs, i) => {
      cs.forEach((text) => {
        const sim = cosine(vecs[o++], targets[i]);
        if (sim > best[i].similarity) best[i] = { text, similarity: sim };
      });
    });
  }
  return best;
}

// ---- model_6 modify~ (process 5): inverted sentence -> `count` fluent concept sentences
export async function polishVariants(inverted: string, count: number): Promise<string[]> {
  const prompt = `The sentence below was produced by inverting an edited sentence embedding, so it may be awkward or ungrammatical. Write ${count} fluent, natural sentences that keep its meaning, topic and tone. Vary wording and structure across them, but do not add new content.\n\nSentence: ${inverted}\n\nReply with a JSON array of exactly ${count} strings.`;
  return callLLMJson({ role: 'model_6 modify', system: JSON_ONLY, prompt }, (v) => asStringArray(v, count));
}

// ---- model_6 modify~ (process 6): inverted interpolation sentences -> fluent ones (one-to-one)
export async function polishEach(inverted: string[]): Promise<string[]> {
  const n = inverted.length;
  const prompt = `Each sentence below was produced by inverting a sentence embedding, so it may be awkward or ungrammatical. Rewrite each as one fluent, natural sentence that keeps its meaning, topic and tone. Keep them in order; they form a gradual transition, so do not make neighbouring sentences more or less similar than they are.\n\n${inverted.map((s, i) => `${i}. ${s}`).join('\n')}\n\nReply with a JSON array of exactly ${n} strings.`;
  return callLLMJson({ role: 'model_6 modify', system: JSON_ONLY, prompt }, (v) => asStringArray(v, n));
}

// ---- process 7: model_6 generate~ (sentence -> prompt ideas)
export async function promptIdeas(sentence: string): Promise<string[]> {
  const prompt = `A user picked this sentence from their dataset and wants an LLM to create new sentences based on it:\n\n"${sentence}"\n\nSuggest 5 short, varied instructions they could give (e.g. change tone, perspective, topic detail, length, sentiment, audience). Each instruction should be one imperative sentence.\n\nReply with a JSON array of 5 strings.`;
  return callLLMJson({ role: 'model_6 generate (ideas)', system: JSON_ONLY, prompt }, (v) => asStringArray(v).slice(0, 5));
}

// ---- process 7: model_6 generate~ (sentence + prompt + count -> llm sentences)
export async function generateFromPrompt(sentence: string, instruction: string, count: number): Promise<string[]> {
  const prompt = `Source sentence: "${sentence}"\n\nInstruction: ${instruction}\n\nWrite ${count} new sentences that follow the instruction, using the source sentence as the starting point. Each must be a single sentence and all must differ from each other.\n\nReply with a JSON array of exactly ${count} strings.`;
  return callLLMJson({ role: 'model_6 generate', system: JSON_ONLY, prompt }, (v) => asStringArray(v, count));
}
