/**
 * Process 8 (image-derived modifiers + integration) and Process 14 (cluster-modifier integration).
 */
import { callModelJson, ModelError } from '../providers/llm.js';
import { clipEmbedTexts } from '../providers/embeddings.js';
import { dot } from '../tools/vector.js';
import { getCorpus } from './corpus.js';
import { imageCaption, imageEmbedding } from './images.js';
import { INTEGRATION_EXAMPLES } from '../data/integrationExamples.js';
import type { ImageModifiersResponse } from '../../shared/types.js';

export const N_KEYWORDS = 12;
const CAPTION_WEIGHT = 0.5;

/**
 * model_4 match: CLIP-Interrogator-style keyword matching. Each modifier is scored by its CLIP similarity
 * to the image plus (weighted) its similarity to the model_5 caption.
 */
export async function matchKeywords(imageId: string, caption: string, k = N_KEYWORDS): Promise<string[]> {
  const corpus = await getCorpus();
  const img = await imageEmbedding(imageId);
  const [cap] = await clipEmbedTexts([caption]);
  return corpus.modifierCorpus
    .map((m, i) => ({
      m,
      s: dot(img, corpus.modifierEmbeddings[i]) + CAPTION_WEIGHT * dot(cap, corpus.modifierEmbeddings[i]),
    }))
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.m);
}

/** tool_1 compose: drop modifiers already present in the prompt. */
export function composeImageModifiers(matched: string[], prompt: string): string[] {
  const p = prompt.toLowerCase();
  return matched.filter((m) => !p.includes(m.toLowerCase().replace(/^by /, '')));
}

export async function imageModifiers(imageId: string, imagePrompt: string): Promise<ImageModifiersResponse> {
  const caption = await imageCaption(imageId); // model_5 generate~
  const matchedKeywords = await matchKeywords(imageId, caption); // model_4 match
  return { caption, matchedKeywords, imageModifiers: composeImageModifiers(matchedKeywords, imagePrompt) };
}

/** tool_1 compose: few-shot integration_query from the eight curated examples. */
export function composeIntegrationQuery(imagePrompt: string, modifier: string): string {
  const shots = INTEGRATION_EXAMPLES.map(
    (e) => `Prompt: ${e.prompt}\nModifier: ${e.modifier}\nResult: ${e.result}`,
  ).join('\n\n');
  return (
    'Integrate the modifier into the text-to-image prompt. Keep the subject and all existing content, place the ' +
    'modifier where it reads naturally, and avoid redundancy: if the prompt already contains a similar or ' +
    'conflicting modifier, merge or replace it instead of repeating.\n\n' +
    `${shots}\n\nPrompt: ${imagePrompt}\nModifier: ${modifier}\nResult:\n\n` +
    'Return JSON {"prompt": "<result>"}.'
  );
}

export function checkIntegrated(v: unknown): string {
  const p = String((v as { prompt?: unknown })?.prompt ?? '').replace(/\s+/g, ' ').trim();
  if (!p) throw new ModelError('empty integrated prompt');
  return p.slice(0, 800);
}

/** model_1 modify~: integrate one modifier into image_prompt. */
export async function integrateModifier(imagePrompt: string, modifier: string) {
  const integrationQuery = composeIntegrationQuery(imagePrompt, modifier);
  const prompt = await callModelJson(
    { prompt: integrationQuery, system: 'You edit text-to-image prompts. Answer only with JSON.' },
    checkIntegrated,
  );
  return { integrationQuery, imagePrompt: prompt };
}
