// Process 4 (Prepare semantic concepts) and the tool_4 match step of process 5.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { embed, cosine } from './embed.js';
import { trainGatedSAE, encode, conceptVector } from './sae.js';
import { callModel } from './llm.js';
import { state, type Concept } from './state.js';

const REFERENCE_FILE = new URL('./data/reference.txt', import.meta.url);

export function loadReferenceSentences(): string[] {
  const bundled = readFileSync(REFERENCE_FILE, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  // reference_sentences_1 = bundled general corpus + the loaded dataset (deduplicated)
  return [...new Set([...bundled, ...state.dataset.map((s) => s.text)])];
}

/** model_4: describe each concept from its top-activating examples. */
export async function labelConcepts(examples: string[][]): Promise<string[]> {
  const out: string[] = [];
  const BATCH = 20;
  const jobs: Promise<string[]>[] = [];
  for (let b = 0; b < examples.length; b += BATCH) {
    const chunk = examples.slice(b, b + BATCH);
    const schema = z.object({ labels: z.array(z.string().min(1).max(60)).length(chunk.length) });
    jobs.push(
      callModel({
        label: 'model_4 label concepts',
        system:
          'Each numbered group lists sentences that most strongly activate one learned feature (a semantic concept) of a sparse autoencoder trained on sentence embeddings. ' +
          'Describe each concept in 2-5 lowercase words naming the shared meaning, topic, tone, or style (e.g. "late delivery complaints", "polite questions", "past tense"). ' +
          'Output {"labels": [...]} with one label per group, in order.',
        prompt: chunk.map((ex, i) => `Concept ${i}:\n${ex.map((t) => `- ${t}`).join('\n')}`).join('\n\n'),
        schema,
      }).then((r) => r.labels),
    );
  }
  for (const labels of await Promise.all(jobs)) out.push(...labels.map((l) => l.trim().toLowerCase()));
  return out;
}

export async function prepareConcepts(): Promise<void> {
  const version = state.version;
  const st = state.conceptStatus;
  const stale = () => state.version !== version;
  try {
    Object.assign(st, { phase: 'embedding', progress: 0, info: '' });
    state.referenceSentences = loadReferenceSentences();
    // model_1 translate → reference_embeddings_1
    state.referenceEmbeddings = await embed(state.referenceSentences);
    if (stale()) return;
    // model_3 train → concept_vectors_1
    st.phase = 'training';
    await new Promise((r) => setImmediate(r));
    const sae = trainGatedSAE(state.referenceEmbeddings, {
      onProgress: (p, info) => { st.progress = p; st.info = info; },
    });
    if (stale()) return;
    // tool_4 match → concept_examples_1
    st.phase = 'matching';
    const acts = state.referenceEmbeddings.map((e) => encode(sae, e).f);
    const candidates: { j: number; examples: string[]; steerScale: number; frequency: number }[] = [];
    for (let j = 0; j < sae.latents; j++) {
      const ranked = acts.map((f, i) => ({ i, a: f[j] })).filter((x) => x.a > 0).sort((a, b) => b.a - a.a);
      if (ranked.length < 2) continue; // dead or degenerate latent
      const top = ranked.slice(0, 8);
      const meanTop = top.reduce((s, x) => s + x.a, 0) / top.length;
      candidates.push({
        j,
        examples: top.map((x) => state.referenceSentences[x.i]),
        steerScale: meanTop / sae.scale,
        frequency: ranked.length / acts.length,
      });
    }
    // model_4 generate~ → concept_labels_1
    st.phase = 'labelling';
    const labels = await labelConcepts(candidates.map((c) => c.examples.slice(0, 6)));
    if (stale()) return;
    state.sae = sae;
    state.conceptVectors = candidates.map((c) => conceptVector(sae, c.j));
    state.concepts = candidates.map((c, k): Concept => ({
      id: c.j, label: labels[k], examples: c.examples, steerScale: c.steerScale, frequency: c.frequency,
    }));
    Object.assign(st, { phase: 'ready', progress: 1, info: `${state.concepts.length} concepts` });
  } catch (e) {
    console.error(e);
    Object.assign(st, { phase: 'error', info: String(e).slice(0, 300) });
  }
}

export interface SuggestedConcept { id: number; label: string; activation: number; similarity: number; reason: 'present' | 'related'; examples: string[] }

/** tool_4 match: concepts present in the selected sentence and concepts closest to it. */
export function suggestConcepts(embedding: number[], n = 6): SuggestedConcept[] {
  if (!state.sae) return [];
  const { f } = encode(state.sae, embedding);
  const all = state.concepts.map((c, k) => ({
    id: c.id, label: c.label, examples: c.examples.slice(0, 3),
    activation: f[c.id], similarity: cosine(embedding.map((v, i) => v - state.sae!.mean[i]), state.conceptVectors[k]),
  }));
  const present = all.filter((c) => c.activation > 0).sort((a, b) => b.activation - a.activation).slice(0, n)
    .map((c) => ({ ...c, reason: 'present' as const }));
  const ids = new Set(present.map((c) => c.id));
  const related = all.filter((c) => !ids.has(c.id)).sort((a, b) => b.similarity - a.similarity).slice(0, n)
    .map((c) => ({ ...c, reason: 'related' as const }));
  return [...present, ...related];
}
