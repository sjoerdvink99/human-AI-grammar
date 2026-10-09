// Process 6 — Compose and Approve Personalized Feedback
import { callModel } from '../llm.ts';
import { embedTexts } from '../embed.ts';
import { cosine } from '../../shared/similarity.ts';
import type { FeedbackRequest, Material, RetrievedPassage } from '../../shared/types.ts';

/** Split learning materials into paragraph chunks of roughly 60–220 words. */
export function chunkMaterials(materials: Material[]): { materialName: string; text: string }[] {
  const chunks: { materialName: string; text: string }[] = [];
  for (const m of materials) {
    let buf = '';
    for (const para of m.text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
      buf = buf ? `${buf} ${para}` : para;
      if (buf.split(' ').length >= 60) {
        chunks.push({ materialName: m.name, text: buf.split(' ').slice(0, 220).join(' ') });
        buf = '';
      }
    }
    if (buf) chunks.push({ materialName: m.name, text: buf });
  }
  return chunks;
}

/**
 * tool_3 match: embedding-based retrieval of passages from learning materials relevant to the
 * selected essay and rubric snippets. Returns [] when no materials are uploaded.
 */
export async function retrievePassages(
  essaySnippets: string[],
  rubricSnippets: string[],
  materials: Material[],
  k = 3,
): Promise<RetrievedPassage[]> {
  const chunks = chunkMaterials(materials).slice(0, 60);
  if (chunks.length === 0) return [];
  const query = [...essaySnippets, ...rubricSnippets].join(' ');
  const axes = [...rubricSnippets, ...essaySnippets].slice(0, 10);
  const [q, ...vecs] = await embedTexts([query, ...chunks.map((c) => c.text)], axes);
  return chunks
    .map((c, i) => ({ ...c, score: cosine(q, vecs[i]) }))
    .filter((c) => c.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** model_1 generate~ : snippets + request + retrieved passages → feedback_drafts_1* */
export async function generateFeedbackDrafts(
  essaySnippets: string[],
  rubricSnippets: string[],
  request: FeedbackRequest,
  passages: RetrievedPassage[],
): Promise<string[]> {
  const task =
    request === 'justification'
      ? 'Write feedback that JUSTIFIES the assessment: explain to the student how the quoted excerpts relate to the rubric descriptors.'
      : 'Write feedback that SUGGESTS AN IMPROVEMENT: tell the student concretely how to revise the quoted excerpts to better meet the rubric descriptors.';
  const out = await callModel<{ drafts: string[] }>({
    role: 'model_1 generate (feedback)',
    system:
      'You draft personalised feedback for a student on behalf of their grader. Address the student directly ("you"), ' +
      'be specific and kind, refer to their own words, 2–4 sentences per draft. Produce exactly 3 alternatives that ' +
      'differ in emphasis or tone. If course material passages are provided, ground advice in them where relevant ' +
      'and mention the material by name. Do not mention scores.',
    prompt:
      `${task}\n\nSTUDENT EXCERPTS:\n${essaySnippets.map((s) => `- "${s}"`).join('\n') || '(none selected)'}\n\n` +
      `RUBRIC DESCRIPTORS:\n${rubricSnippets.map((s) => `- ${s}`).join('\n') || '(none selected)'}\n\n` +
      (passages.length ? `COURSE MATERIAL PASSAGES:\n${passages.map((p) => `[${p.materialName}] ${p.text}`).join('\n\n')}` : ''),
    schema: {
      type: 'object',
      properties: { drafts: { type: 'array', items: { type: 'string' } } },
      required: ['drafts'],
    },
  });
  const drafts = (out.drafts ?? []).map((d) => String(d).trim()).filter(Boolean);
  if (drafts.length === 0) throw new Error('Model returned no feedback drafts');
  return drafts.slice(0, 3);
}
