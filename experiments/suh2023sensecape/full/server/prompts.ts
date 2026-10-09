/**
 * [tool extract] / [tool compose] steps: each function builds one prompt
 * from only the representations available in the preceding design state.
 */

export interface Turn {
  prompt: string;
  response: string;
}

/** Process 2 [tool extract]: the node text is used directly as the prompt (prompt_1). */
export function composePrompt(nodeText: string): string {
  return nodeText.trim();
}

/** Process 3 [tool compose]: explanation request prefixed to the node text (explanation_prompt_1). */
export function composeExplanationPrompt(nodeText: string): string {
  return `Explain the following:\n\n${nodeText.trim()}`;
}

/** Process 11 [tool compose]: explanation of a passage extracted from an earlier response (extracted_content_prompt_1). */
export function composeExtractedContentPrompt(extractedText: string): string {
  return (
    'The following passage was extracted from a longer answer. Explain what it means, ' +
    'define any important terms it uses, and give helpful context:\n\n' +
    `"${extractedText.trim()}"`
  );
}

/** Process 4 [tool compose]: request for 25 exploratory questions (question_prompt_1). */
export function composeQuestionPrompt(nodeText: string): string {
  return (
    'Generate exactly 25 diverse exploratory questions about the content below. ' +
    'Cover definitions, causes, mechanisms, history, comparisons, implications, controversies, and applications. ' +
    'Each question must be a single self-contained sentence ending with a question mark.\n\n' +
    `Content:\n${nodeText.trim()}\n\nReturn JSON: {"questions": [25 strings]}`
  );
}

/** Process 5 [tool compose]: request for related subtopic terms (subtopic_prompt_1). */
export function composeSubtopicPrompt(nodeText: string): string {
  return (
    'List 6 related subtopics worth exploring further for the content below. ' +
    'Each subtopic must be a short term or noun phrase of 1-5 words, not a sentence, and distinct from the others.\n\n' +
    `Content:\n${nodeText.trim()}\n\nReturn JSON: {"subtopics": [strings]}`
  );
}

/** Process 6: follow-up prompt with the conversation so far as context. */
export function composeFollowupPrompt(history: Turn[], followup: string): string {
  const convo = history
    .map((t) => `User: ${t.prompt}\n\nAssistant: ${t.response}`)
    .join('\n\n---\n\n');
  return `Conversation so far:\n\n${convo}\n\n---\n\nUser follow-up: ${followup.trim()}\n\nAnswer the follow-up.`;
}

/** Splits a response into the units ("lines or paragraphs") that get one summary each. */
export function splitParagraphs(text: string): string[] {
  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paras.length ? paras : [text.trim()];
}

/** Process 7 [tool compose]: three prompts, one per abstraction level (abstraction_prompts_1*). */
export function composeAbstractionPrompts(response: string) {
  const paras = splitParagraphs(response);
  const numbered = paras.map((p, i) => `[${i + 1}] ${p}`).join('\n\n');
  return {
    paragraphs: paras,
    lineSummaries:
      `Below are ${paras.length} numbered paragraphs. Summarize EACH paragraph in one short sentence (max 15 words). ` +
      `Return exactly ${paras.length} summaries in order.\n\n${numbered}\n\nReturn JSON: {"line_summaries": [strings]}`,
    summary:
      'Summarize the whole text below in one or two sentences (max 40 words).\n\n' +
      `${response}\n\nReturn JSON: {"summary": string}`,
    keywords:
      'Extract 3 to 8 keywords or key phrases (1-3 words each) that capture the text below.\n\n' +
      `${response}\n\nReturn JSON: {"keywords": [strings]}`,
  };
}

/** Process 14: summarize all canvas texts into a single overarching topic. */
export function composeCanvasTopicPrompt(texts: string[]): string {
  const joined = texts.map((t, i) => `(${i + 1}) ${t.slice(0, 1500)}`).join('\n\n');
  return (
    'The following texts are the contents of one canvas in an exploration tool. ' +
    'Give a single overarching topic for the canvas as a short title of 1-6 words.\n\n' +
    `${joined}\n\nReturn JSON: {"topic": string}`
  );
}

/** Process 15 [tool compose]: subtopics to populate a child canvas (dive_subtopic_prompt_1). */
export function composeDiveSubtopicPrompt(diveTopic: string): string {
  return (
    `A user is diving deeper into the topic "${diveTopic.trim()}". ` +
    'Recommend 6 subtopics to explore within it. Each must be a short term or noun phrase of 1-5 words.\n\n' +
    'Return JSON: {"subtopics": [strings]}'
  );
}

/** Process 17 [tool compose]: one generated subtopic for the selected parent canvas (hierarchy_subtopic_prompt_1). */
export function composeHierarchySubtopicPrompt(
  parentTopic: string,
  existingChildren: string[],
  ancestors: string[] = [],
): string {
  return (
    `A topic hierarchy has a canvas about "${parentTopic.trim()}"` +
    (ancestors.length ? ` (within ${ancestors.map((a) => `"${a}"`).join(' > ')}).` : '.') +
    (existingChildren.length
      ? ` It already has these subtopics: ${existingChildren.map((c) => `"${c}"`).join(', ')}.`
      : '') +
    ' Suggest ONE new subtopic of it that stays within the same subject area as the hierarchy and is not already present, as a short title of 1-5 words.\n\n' +
    'Return JSON: {"topic": string}'
  );
}
