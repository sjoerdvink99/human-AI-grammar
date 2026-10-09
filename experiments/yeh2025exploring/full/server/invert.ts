// model_5: embedding inversion (vector → text).
// No dedicated inversion network is available locally, so this is a vec2text-style
// iterative decoder: everything the language model sees is derived from the target
// vector alone (nearest corpus sentences + active SAE concepts), candidates are embedded
// with model_1 and the candidate closest to the target vector wins. One correction
// round runs when the best candidate is still far from the target.
import { z } from 'zod';
import { callModel } from './llm.js';
import { embed, cosine } from './embed.js';
import { encode } from './sae.js';
import { state, corpusForDecoding } from './state.js';

export interface Inversion { text: string; cosine: number }

const SYSTEM =
  'You are an embedding inversion decoder. You are given clues derived from a target point in a sentence-embedding space: ' +
  'the nearest known sentences with their cosine similarity to the target, and semantic features active at the target. ' +
  'Write candidate sentences whose embedding would land as close as possible to the target point: blend the content, ' +
  'topic and style of the neighbours in proportion to their similarity, and express the active features. ' +
  'Each candidate is one natural sentence of similar length to the neighbours. Output {"candidates": [..]}.';

const schema = z.object({ candidates: z.array(z.string().min(2).max(400)).min(1).max(8) });

function clues(target: number[]) {
  const corpus = corpusForDecoding();
  const neighbours = corpus
    .map((c) => ({ text: c.text, sim: cosine(target, c.emb) }))
    .sort((a, b) => b.sim - a.sim)
    .filter((c, i, arr) => arr.findIndex((d) => d.text === c.text) === i)
    .slice(0, 8);
  let features: { label: string; strength: number }[] = [];
  if (state.sae) {
    const { f } = encode(state.sae, target);
    features = state.concepts
      .map((c) => ({ label: c.label, strength: f[c.id] }))
      .filter((c) => c.strength > 0)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 6);
  }
  return { neighbours, features };
}

export async function invertEmbedding(target: number[], candidatesPerRound = 4): Promise<Inversion> {
  const { neighbours, features } = clues(target);
  const base =
    `Nearest sentences (cosine to target):\n${neighbours.map((n) => `${n.sim.toFixed(3)}  ${n.text}`).join('\n')}\n\n` +
    (features.length ? `Active features at target (strength):\n${features.map((f) => `${f.strength.toFixed(2)}  ${f.label}`).join('\n')}\n\n` : '');
  let best: Inversion = { text: neighbours[0]?.text ?? '', cosine: -1 };
  let tried: Inversion[] = [];
  for (let round = 0; round < 2; round++) {
    const feedback = tried.length
      ? `Previous candidates (cosine to target — higher is better, aim above ${(best.cosine + 0.05).toFixed(2)}):\n${tried.map((t) => `${t.cosine.toFixed(3)}  ${t.text}`).join('\n')}\n\n`
      : '';
    const res = await callModel({
      label: `model_5 invert r${round}`,
      system: SYSTEM,
      prompt: `${base}${feedback}Write ${candidatesPerRound} candidate sentences.`,
      schema,
    });
    const embs = await embed(res.candidates);
    tried = res.candidates.map((text, i) => ({ text, cosine: cosine(target, embs[i]) }));
    for (const t of tried) if (t.cosine > best.cosine) best = t;
    if (best.cosine > 0.85) break;
  }
  return best;
}
