// Process 2, [model_1 generate]~ : annotation_images + annotated_text + stroke_types + history_matches
//                                  -> purpose_options (exactly four)
import { callModel } from './llm.ts';
import type { AnnotatedText, AnnotationImages, HistoryEntry, StrokeType } from '../src/types.ts';

export interface InferPurposeInput {
  annotationImages: AnnotationImages;
  annotatedText: AnnotatedText;
  strokeTypes: StrokeType[];
  historyMatches: HistoryEntry[];
  /** Options shown in an earlier round, so a regeneration offers different ones. */
  avoid?: string[];
}

const SYSTEM = `You help a teacher who reviews student essays with a digital pen.
The teacher drew a handwritten mark on the essay. Your job is to infer WHY they made the mark:
the feedback purpose behind it (e.g. "Spelling error: 'alot' should be 'a lot'", "Comma splice: split into two sentences",
"Unsupported claim: needs evidence or a source", "Strong point: well-argued").
Each purpose is one short, concrete sentence (max ~15 words) phrased as feedback the teacher could give,
specific to the marked text, not generic. Give exactly four DIFFERENT plausible purposes, most likely first.
Use the stroke kinds (e.g. strikethrough usually means delete/wrong, circle often means a word-level error,
margin marks often mean a paragraph-level comment) and the teacher's past confirmed purposes for similar marks
as strong evidence of their habits. If handwriting is visible in the images (e.g. "sp", "?", "awk"), read it.`;

const SCHEMA = {
  type: 'object',
  properties: {
    options: { type: 'array', items: { type: 'string' }, minItems: 4, maxItems: 4 },
  },
  required: ['options'],
  additionalProperties: false,
};

export async function inferPurpose(input: InferPurposeInput): Promise<string[]> {
  const history = input.historyMatches.length
    ? input.historyMatches
        .map((h) => `- marks [${h.strokeTypes.join(', ')}] on "${h.annotatedText}" -> purpose: "${h.purpose}"`)
        .join('\n')
    : '(none yet)';

  const prompt = `Stroke kinds in this annotation: ${input.strokeTypes.join(', ') || 'unknown'}

Text under / next to the ink:
"${input.annotatedText.marked || '(no words directly under the ink)'}"

Surrounding sentence(s):
"${input.annotatedText.context}"

The teacher's past annotations that look similar:
${history}
${input.avoid?.length ? `\nThe teacher rejected these suggestions, propose different ones:\n${input.avoid.map((a) => `- ${a}`).join('\n')}\n` : ''}
Two images: "close_up" shows the ink on the text; "context" shows a wider area of the page.
Return JSON {"options": [four purposes]}.`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel<{ options: unknown }>({
      role: 'model_1',
      model: process.env.MODEL_1 ?? 'sonnet',
      system: SYSTEM,
      prompt,
      schema: SCHEMA,
      images: [
        { name: 'close_up', dataUrl: input.annotationImages.closeUp },
        { name: 'context', dataUrl: input.annotationImages.context },
      ],
    });
    const options = validateOptions(out.options);
    if (options) return options;
  }
  throw new Error('model_1 did not return four distinct purposes');
}

/** Validation of purpose_options: exactly four distinct, non-empty strings. */
export function validateOptions(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const options: string[] = [];
  for (const o of raw) {
    if (typeof o !== 'string') continue;
    const t = o.trim().replace(/\s+/g, ' ');
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    options.push(t.length > 200 ? t.slice(0, 200) + '…' : t);
  }
  return options.length === 4 ? options : null;
}
