// tool_1 compose steps that build model inputs. Each function uses only the representations
// present in the preceding state of the design.
import type { IntegrationExample, SteeredSubjectQuery } from '../shared/types';

/** P1 tool_1 compose: atomic_subject → subject_query */
export function composeSubjectQuery(atomicSubject: string): string {
  return [
    `Atomic subject: "${atomicSubject.trim()}"`,
    'Write 5 distinct, vivid subject descriptions for a text-to-image prompt that elaborate this subject.',
    'Each description says what the subject is, what it is doing, and where — one sentence, 10–25 words.',
    'Vary pose, setting, and mood across the five. Do not mention art styles, media, artists, cameras or rendering terms.',
  ].join('\n');
}

/** P2 tool_1 compose: suggestions + history + subject_prompt + steering_instruction → steered_subject_query */
export function composeSteeredSubjectQuery(input: {
  atomicSubject: string;
  subjectPrompt: string;
  subjectSuggestions: string[];
  steeringInstruction: string;
}): SteeredSubjectQuery {
  return {
    atomicSubject: input.atomicSubject.trim(),
    currentSubject: input.subjectPrompt.trim(),
    previousSuggestions: input.subjectSuggestions,
    steering: input.steeringInstruction.trim(),
  };
}

const EMPHASES = ['colour palette', 'lighting and atmosphere', 'composition and viewpoint', 'medium and texture', 'mood', 'level of detail'];

/** P5 tool_1 compose: subject_prompt + atomic_style + retrieved_examples → style_queries* */
export function composeStyleQueries(input: {
  subjectPrompt: string;
  atomicStyle: string;
  retrievedExamples: string[];
  count: number;
}): string[] {
  const { subjectPrompt, atomicStyle, retrievedExamples, count } = input;
  const queries: string[] = [];
  for (let i = 0; i < count; i++) {
    // Each query foregrounds a different pair of community examples and a different emphasis so the variants differ.
    const focus = [retrievedExamples[(2 * i) % retrievedExamples.length], retrievedExamples[(2 * i + 1) % retrievedExamples.length]].filter(Boolean);
    queries.push([
      `Subject: ${subjectPrompt.trim()}`,
      `Requested style: ${atomicStyle.trim()}`,
      'Community prompts that use this style (learn their vocabulary of style keywords, do not copy their subjects):',
      ...focus.map((e) => `- ${e}`),
      `Emphasis for this variant: ${EMPHASES[i % EMPHASES.length]}.`,
      'Write one complete text-to-image prompt of at most 70 words: the subject first, then comma-separated style keywords in the requested style.',
    ].join('\n'));
  }
  return queries;
}

function examplesBlock(examples: IntegrationExample[]): string {
  return examples.map((e) => `Prompt: ${e.prompt}\nKeyword: ${e.modifier}\nResult: ${e.result}`).join('\n\n');
}

/** P8 tool_1 compose: image_prompt + selected_modifier + integration_examples → integration_query */
export function composeIntegrationQuery(imagePrompt: string, selectedModifier: string, examples: IntegrationExample[]): string {
  return [
    'Integrate the keyword into the text-to-image prompt so it reads naturally. Keep everything else in the prompt.',
    '',
    examplesBlock(examples),
    '',
    `Prompt: ${imagePrompt.trim()}`,
    `Keyword: ${selectedModifier.trim()}`,
    'Result:',
  ].join('\n');
}

/** P14 tool_1 compose: image_prompt + selected_cluster_modifier + integration_examples → cluster_integration_query */
export function composeClusterIntegrationQuery(imagePrompt: string, clusterModifier: string, examples: IntegrationExample[]): string {
  return [
    'The keyword below characterises a cluster of generated images the user is interested in.',
    'Integrate the keyword into the text-to-image prompt so that new images move toward that cluster. Keep everything else in the prompt.',
    '',
    examplesBlock(examples),
    '',
    `Prompt: ${imagePrompt.trim()}`,
    `Keyword: ${clusterModifier.trim()}`,
    'Result:',
  ].join('\n');
}
