// @ts-check
// Every [tool compose] step that builds a model prompt. One prompt per model operation,
// built only from the representations in the state before that operation.

export const ANNOTATION_RULES = `Annotate the entities and relationships in your text inline, so that each paragraph can be drawn as a node-link diagram.

1. Entity: wrap a key concept, object, person, place, event or quantity as [[surface text|eN]], where eN is an id like e1, e2, e3. Use the same id every time the same entity is mentioned again, in any paragraph.
2. Relationship: wrap the words that express how two entities relate as [[relational phrase|eA->eB|high]] or [[relational phrase|eA->eB|low]]. eA is the source entity and eB the target entity; both must be annotated as entities somewhere in the text. Use "high" for relationships central to the answer and "low" for secondary detail.
3. Annotate 3 to 8 entities and at least 2 relationships per paragraph. Do not nest annotations. Do not use the characters [[, ]] or | for anything else.
4. Keep the text fluent and readable: the annotations wrap existing words, they do not replace them.

Example:
[[Photosynthesis|e1]] [[takes place in|e1->e2|high]] the [[chloroplasts|e2]] of plant cells, where [[chlorophyll|e3]] [[absorbs|e3->e4|high]] [[sunlight|e4]]. The process [[produces|e1->e5|high]] [[glucose|e5]] and [[releases|e1->e6|low]] [[oxygen|e6]] as a by-product.`;

const SYSTEM_ANSWER = 'You are a knowledgeable assistant that answers questions in clear, well-structured prose with inline entity and relationship annotations. Output only the annotated text: no preamble, no headings, no markdown, no code fences.';

/** process 1: question + annotation_rules -> initial_prompt */
export function composeInitialPrompt({ question, annotationRules }) {
  return {
    system: SYSTEM_ANSWER,
    prompt: `${annotationRules || ANNOTATION_RULES}

Answer the question below in 3 to 5 paragraphs separated by a blank line. Each paragraph should cover one aspect of the answer.

Question: ${question}`,
  };
}

/** process 2: one annotation_error -> correction_prompt */
export function composeCorrectionPrompt({ sentence, problems, glossary, annotationRules }) {
  return {
    system: 'You fix inline annotation markup. Output only the corrected sentence, nothing else.',
    prompt: `${annotationRules || ANNOTATION_RULES}

The sentence below breaks these annotation rules.
Problems:
${problems.map((p) => `- ${p}`).join('\n')}

Entities already defined in the text (reuse these ids where they fit; you may also annotate a missing entity in this sentence):
${glossary || '(none)'}

Sentence:
${sentence}

Return the same sentence with corrected annotations. Keep the wording unchanged.`,
  };
}

/** process 3: one annotated paragraph -> summary_prompt */
export function composeSummaryPrompt({ annotatedParagraph, annotationRules }) {
  return {
    system: SYSTEM_ANSWER,
    prompt: `${annotationRules || ANNOTATION_RULES}

Summarize the annotated paragraph below in one or two short sentences that keep only its central point. Annotate the summary with the same rules; reuse the entity ids from the paragraph for the same entities. Annotate 2 to 5 entities and at least 1 relationship.

Paragraph:
${annotatedParagraph}`,
  };
}

/** process 4: one plain paragraph -> outline_prompt */
export function composeOutlinePrompt({ paragraph }) {
  return {
    system: 'You convert prose into concise hierarchical outlines. Output only a markdown bullet list, no preamble and no code fences.',
    prompt: `Convert the paragraph below into a markdown bullet outline: 2 to 5 top-level bullets of a few words each, with nested bullets (indented by two spaces) for supporting details.

Paragraph:
${paragraph}`,
  };
}

const NODE_REQUESTS = {
  explain: 'Explain this concept in more depth: what it is and why it matters in this context.',
  examples: 'Give concrete examples of this concept relevant to the question.',
  related: 'Describe related concepts and how they connect to this one.',
};
export const NODE_REQUEST_OPTIONS = Object.keys(NODE_REQUESTS);

/** process 5: annotated_paragraphs + selected_node + node_request -> node_prompt */
export function composeNodePrompt({ question, annotatedParagraphs, nodeLabel, nodeId, request, nextId, annotationRules }) {
  return {
    system: SYSTEM_ANSWER,
    prompt: `${annotationRules || ANNOTATION_RULES}

Original question: ${question}

Current annotated answer:
${annotatedParagraphs.join('\n\n')}

The reader selected the entity "${nodeLabel}" (${nodeId}). ${NODE_REQUESTS[request] ?? NODE_REQUESTS.explain}

Write exactly one new paragraph (3 to 5 sentences) about it. Annotate it with the same rules. Refer to "${nodeLabel}" as ${nodeId} and reuse existing ids for entities already in the answer; number new entities from e${nextId} upward.`,
  };
}

/** process 6: annotated_paragraphs + selected_paragraph -> paragraph_expansion_prompt */
export function composeParagraphExpansionPrompt({ question, annotatedParagraphs, index, nextId, annotationRules }) {
  return {
    system: SYSTEM_ANSWER,
    prompt: `${annotationRules || ANNOTATION_RULES}

Original question: ${question}

Current annotated answer:
${annotatedParagraphs.map((p, i) => `[Paragraph ${i + 1}] ${p}`).join('\n\n')}

Continue paragraph ${index + 1} with 2 or 3 additional sentences that add detail to what it says. Output only the new sentences (not the existing paragraph), annotated with the same rules. Reuse existing ids for entities already in the answer; number new entities from e${nextId} upward.`,
  };
}

/** process 7: question + annotated_paragraphs + add_paragraph_request -> additional_paragraph_prompt */
export function composeAdditionalParagraphPrompt({ question, annotatedParagraphs, nextId, annotationRules }) {
  return {
    system: SYSTEM_ANSWER,
    prompt: `${annotationRules || ANNOTATION_RULES}

Question: ${question}

Current annotated answer:
${annotatedParagraphs.join('\n\n')}

Write exactly one additional paragraph (3 to 5 sentences) that continues the answer with an aspect not yet covered. Annotate it with the same rules. Reuse existing ids for entities already in the answer; number new entities from e${nextId} upward.`,
  };
}
