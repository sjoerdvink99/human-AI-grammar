// Process 3, [model_2 generate]~ : document_text + confirmed_purpose -> suggested_annotations
// (word_positions and page_images stay on the client; they are used by the following [tool match].)
import { callModel } from './llm.ts';
import type { SuggestedAnnotation } from '../src/types.ts';

export interface GenerateFeedbackInput {
  documentText: string;
  confirmedPurpose: string;
  /** Text the reviewer marked; that passage already has the feedback, so it is excluded. */
  sourceText?: string;
}

const SYSTEM = `You assist a teacher reviewing a student essay. The teacher just annotated one passage and
confirmed the purpose of that annotation. Scan the WHOLE essay for OTHER passages where the same feedback applies
(the same kind of error, weakness, or strength). For each, return:
- "sentence": the sentence copied EXACTLY, character for character, from the essay text;
- "target_words": optionally, the exact word or short phrase inside that sentence the feedback is about (omit if the whole sentence);
- "feedback": a short comment (1-2 sentences) in the teacher's voice, written for the student, specific to that sentence.
Only include passages where the feedback genuinely applies; return an empty list if none do. At most 8 items.
Do not include the passage the teacher already annotated.`;

const SCHEMA = {
  type: 'object',
  properties: {
    annotations: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          sentence: { type: 'string' },
          target_words: { type: 'string' },
          feedback: { type: 'string' },
        },
        required: ['sentence', 'feedback'],
        additionalProperties: false,
      },
    },
  },
  required: ['annotations'],
  additionalProperties: false,
};

export async function generateFeedback(input: GenerateFeedbackInput): Promise<SuggestedAnnotation[]> {
  const prompt = `Confirmed purpose of the teacher's annotation:
"${input.confirmedPurpose}"
${input.sourceText ? `\nThe teacher's annotation was on: "${input.sourceText}" (already covered, skip it)\n` : ''}
Essay text:
"""
${input.documentText}
"""

Return JSON {"annotations": [...]}.`;

  const out = await callModel<{ annotations: unknown }>({
    role: 'model_2',
    model: process.env.MODEL_2 ?? 'sonnet',
    system: SYSTEM,
    prompt,
    schema: SCHEMA,
  });
  return validateSuggestions(out.annotations);
}

/** Validation of suggested_annotations: well-formed items, non-empty sentence and feedback, deduplicated. */
export function validateSuggestions(raw: unknown): SuggestedAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: SuggestedAnnotation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { sentence, target_words, feedback } = item as Record<string, unknown>;
    if (typeof sentence !== 'string' || typeof feedback !== 'string') continue;
    const s = sentence.trim();
    const f = feedback.trim();
    if (s.length < 3 || !f) continue;
    const key = `${s.toLowerCase()}|${typeof target_words === 'string' ? target_words.toLowerCase() : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      sentence: s,
      feedback: f,
      ...(typeof target_words === 'string' && target_words.trim() ? { target_words: target_words.trim() } : {}),
    });
  }
  return result.slice(0, 8);
}
