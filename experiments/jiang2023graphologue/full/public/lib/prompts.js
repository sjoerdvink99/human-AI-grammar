// [tool compose] steps: one prompt per model operation, built only from the representations
// present in the state that precedes the model step.

/** annotation_rules_1 */
export const ANNOTATION_RULES = `Annotate the text inline so a program can turn every paragraph into a node-link diagram.

ENTITY: wrap each important concept (a short noun phrase) as [entity text ($N1)].
- Give every distinct concept its own id: $N1, $N2, $N3, ...
- When the same concept is mentioned again (including pronouns or synonyms), reuse its id: [it ($N1)].

RELATIONSHIP: wrap the connecting phrase (usually a verb or preposition) between two entities as
[relationship text ($R, $Nsource, $Ntarget, $H)]
- The last value is saliency: $H when the relationship is central to the paragraph's point, $L when it is a minor detail.

RULES
- Every relationship must connect entities that are annotated in the SAME paragraph.
- Every annotated entity must take part in at least one relationship in its paragraph.
- Never nest brackets. Keep each annotation inside one sentence.
- With all brackets and ids removed the text must read as normal, fluent prose.
- Do not use headings, bullet lists, or Markdown.

EXAMPLE
[Photosynthesis ($N1)] [takes place in ($R, $N1, $N2, $H)] [chloroplasts ($N2)], which [contain ($R, $N2, $N3, $L)] [chlorophyll ($N3)]. [This pigment ($N3)] [absorbs ($R, $N3, $N4, $H)] [sunlight ($N4)] to [power ($R, $N4, $N1, $H)] [the process ($N1)].`;

const SYSTEM = 'You write clear, accurate explanatory text with inline annotations. Output only the requested text, with no preamble and no code fences.';

/**
 * @typedef {{system:string, user:string}} Prompt
 */

/** process 1: question_1 + annotation_rules_1 -> initial_prompt_1 */
export function composeInitialPrompt(question, rules = ANNOTATION_RULES) {
  return {
    system: SYSTEM,
    user: `${rules}

TASK
Answer the question below in 2 to 4 paragraphs separated by one blank line. Each paragraph should cover one aspect of the answer. Continue entity ids across paragraphs: reuse an id when a later paragraph mentions an earlier concept, and number new concepts after the highest id used so far.

QUESTION
${question}`,
  };
}

/** process 2: annotated paragraph + annotation_errors -> correction prompt */
export function composeCorrectionPrompt(annotatedParagraph, sentences, errors, rules = ANNOTATION_RULES) {
  const bySentence = new Map();
  for (const e of errors) { if (!bySentence.has(e.sentenceIndex)) bySentence.set(e.sentenceIndex, []); bySentence.get(e.sentenceIndex).push(e.detail); }
  const listed = [...bySentence.entries()].sort((a, b) => a[0] - b[0])
    .map(([i, ds]) => `Sentence ${i}: ${sentences[i]}\n  Problems:\n${ds.map((d) => '  - ' + d).join('\n')}`).join('\n\n');
  return {
    system: 'You repair inline annotations. Output only a JSON object, no code fences.',
    user: `${rules}

The paragraph below breaks the annotation rules. Fix ONLY the sentences listed. You may re-annotate them (for example add the missing entity annotation, add a relationship, or remove the annotation of an unimportant entity) or rewrite them slightly. Keep the existing ids, keep the meaning, and keep the same sentence count.

PARAGRAPH (sentences are numbered from 0)
${sentences.map((s, i) => `[${i}] ${s}`).join('\n')}

SENTENCES WITH ERRORS
${listed}

Respond with JSON exactly in this shape:
{"sentences":[{"index":<sentence number>,"sentence":"<corrected annotated sentence>"}]}`,
  };
}

/** process 3: annotated paragraph -> summary prompt */
export function composeSummaryPrompt(annotatedParagraph, rules = ANNOTATION_RULES) {
  return {
    system: SYSTEM,
    user: `${rules}

Summarize the annotated paragraph below in exactly ONE sentence, annotated in the same syntax.
- Keep the existing entity ids for the entities you mention. Do not introduce new ids.
- Include only the high-saliency ($H) relationships. Leave out minor details.

PARAGRAPH
${annotatedParagraph}`,
  };
}

/** process 4: plain paragraph -> outline prompt */
export function composeOutlinePrompt(paragraph) {
  return {
    system: 'You restructure text into Markdown outlines. Output only Markdown, no code fences.',
    user: `Restructure the content of the paragraph below as a concise Markdown outline: one short "###" heading, then a nested bullet list (use "-" and two-space indentation for sub-points). Keep all key facts; do not add new information.

PARAGRAPH
${paragraph}`,
  };
}

/** process 5: original response + originating sentence + selected entity + request -> node prompt */
export function composeNodePrompt({ response, sentence, entity, entityId, request, nextId }, rules = ANNOTATION_RULES) {
  const task = request === 'examples'
    ? `Give 2 or 3 concrete examples of "${entity}" that fit the context.`
    : `Explain "${entity}" in 2 or 3 sentences so that a reader new to it understands it in this context.`;
  return {
    system: SYSTEM,
    user: `${rules}

ORIGINAL RESPONSE (annotated; reuse its ids for concepts it already contains)
${response}

SENTENCE WHERE THE CONCEPT APPEARS
${sentence}

TASK
${task}
Write the result as annotated sentences that will be appended to the paragraph containing that sentence.
- Annotate "${entity}" with its existing id ($N${entityId}) whenever you mention it.
- Number new entities from $N${nextId} upward.
- Every relationship must connect entities annotated in your own sentences.
Output only the annotated sentences, as one paragraph.`,
  };
}

/** process 6: response + selected paragraph -> paragraph expansion prompt */
export function composeExpandPrompt({ response, paragraph, nextId }, rules = ANNOTATION_RULES) {
  return {
    system: SYSTEM,
    user: `${rules}

ORIGINAL RESPONSE (for context)
${response}

SELECTED PARAGRAPH (annotated)
${paragraph}

TASK
Tell me more: write 2 or 3 additional sentences about the same aspect of the topic as the selected paragraph. They will be appended to it, so do not repeat what it already says.
- Reuse the paragraph's existing ids when you mention its concepts.
- Number new entities from $N${nextId} upward.
Output only the new annotated sentences, as one paragraph.`,
  };
}

/** process 7: question + response -> additional paragraph prompt */
export function composeAddParagraphPrompt({ question, response, nextId }, rules = ANNOTATION_RULES) {
  return {
    system: SYSTEM,
    user: `${rules}

QUESTION
${question}

RESPONSE SO FAR (annotated)
${response}

TASK
Write ONE more paragraph that continues answering the question with further details or another aspect that the response does not cover yet.
- Reuse existing ids for concepts already mentioned.
- Number new entities from $N${nextId} upward.
Output only the annotated paragraph.`,
  };
}
