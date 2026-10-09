import type { HistoryEntry, StrokeType } from '../src/types.ts';

/** model_1: infers what a pen annotation is for. */
export const PURPOSE_SYSTEM = `You are an assistant that interprets a reader's handwritten pen annotations on a document.
Given what the reader marked and how (stroke types), you infer the reader's likely PURPOSE: the reading goal
that made them mark this text (e.g. "Flag claims that lack supporting evidence", "Collect definitions of key terms").
A purpose must be general enough to apply to other passages of the same document. Answer with JSON only.`;

export function purposePrompt(input: {
  annotatedText: string;
  strokeTypes: StrokeType[];
  historyMatches: HistoryEntry[];
  hasImage: boolean;
}): string {
  const history = input.historyMatches.length
    ? input.historyMatches
        .map((h) => `- Marked "${h.text}" with ${h.strokeTypes.join(', ')} → purpose: "${h.purpose}"`)
        .join('\n')
    : '(no similar past annotations)';
  return `The reader made a pen annotation.

Stroke types: ${input.strokeTypes.join(', ') || 'unknown'}
Annotated text: """${input.annotatedText || '(no text under the ink; it may be a margin mark)'}"""
${input.hasImage ? 'An image of the annotation (page crop with the ink in red) is attached.\n' : ''}
Similar annotations from this reader's history, with the purposes they confirmed:
${history}

Propose exactly 3 distinct, plausible purposes for this annotation, most likely first. Prefer a purpose from
history when it fits. Each purpose is one imperative sentence of at most 15 words that could guide annotating
the rest of the document.

Respond with JSON: {"purposes": ["...", "...", "..."]}`;
}

/** model_2: annotates the document for a confirmed purpose. */
export const ANNOTATE_SYSTEM = `You are a careful reading assistant that annotates documents on behalf of a reader.
You find passages that serve the reader's stated purpose and quote them EXACTLY as they appear in the text.
Answer with JSON only.`;

export function annotatePrompt(input: { documentText: string; purpose: string; maxAnnotations: number }): string {
  return `Reader's purpose: "${input.purpose}"

Document:
"""
${input.documentText}
"""

Find up to ${input.maxAnnotations} passages in the document that the reader would annotate for this purpose.
Rules:
- "quote" must be copied verbatim from the document (same words, same order), between 3 and 40 words.
- Do not paraphrase in "quote". Do not overlap quotes.
- "explanation" is 1-2 sentences addressed to the reader saying why this passage matters for their purpose.

Respond with JSON: {"annotations": [{"quote": "...", "explanation": "..."}]}`;
}
