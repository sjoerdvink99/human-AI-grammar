/**
 * Process 5 — Style extension.
 *   human specify atomic_style -> model_2 translate -> tool_2 match (top 10) -> tool_1 compose style_queries*
 *   -> model_1 expand~ -> styled_prompts* -> tool_1 select (first into editor, done on the client)
 */
import { callModelJson, ModelError } from '../providers/llm.js';
import { embedSentences } from '../providers/embeddings.js';
import { topK } from '../tools/vector.js';
import { getCorpus } from './corpus.js';

export const N_RETRIEVED = 10;

const STYLE_SYSTEM =
  'You extend text-to-image prompts with style modifiers the way an online prompt community writes them: ' +
  'the subject first, then comma-separated modifiers (medium, artist, movement, lighting, colour, mood, quality). ' +
  'Answer with JSON {"prompt": string}.';

export function composeStyleQuery(subject: string, atomicStyle: string, examples: string[]): string {
  return (
    `Example prompts from the community that match the style "${atomicStyle}":\n` +
    examples.map((e, i) => `${i + 1}. ${e}`).join('\n') +
    `\n\nSubject: ${subject}\n` +
    `Write one prompt that keeps this subject unchanged at the start and appends 4-8 comma-separated style ` +
    `modifiers expressing "${atomicStyle}", drawing on the modifiers used in the examples. ` +
    'Return JSON {"prompt": "..."}.'
  );
}

/** Validation: the styled prompt must keep the subject and stay a reasonable length. */
export function checkStyled(subject: string) {
  return (v: unknown): string => {
    let p = String((v as { prompt?: unknown })?.prompt ?? '').replace(/\s+/g, ' ').trim();
    if (!p) throw new ModelError('empty styled prompt');
    if (!p.toLowerCase().startsWith(subject.toLowerCase().slice(0, 20))) {
      // enforce "subject first": re-anchor the subject if the model rewrote it
      const mods = p.split(',').slice(1).join(',').trim();
      p = mods ? `${subject}, ${mods}` : `${subject}, ${p}`;
    }
    return p.slice(0, 600);
  };
}

export async function extendStyle(subjectSuggestions: string[], atomicStyle: string) {
  const corpus = await getCorpus();
  const [styleEmbedding] = await embedSentences([atomicStyle]); // model_2 translate
  const retrievedExamples = topK(styleEmbedding, corpus.communityPrompts, corpus.communityEmbeddings, N_RETRIEVED).map(
    (r) => r.item,
  ); // tool_2 match
  const styleQueries = subjectSuggestions.map((s) => composeStyleQuery(s, atomicStyle, retrievedExamples));
  const styledPrompts = await Promise.all(
    styleQueries.map((q, i) => callModelJson({ prompt: q, system: STYLE_SYSTEM }, checkStyled(subjectSuggestions[i]))),
  ); // model_1 expand~
  return { retrievedExamples, styledPrompts };
}
