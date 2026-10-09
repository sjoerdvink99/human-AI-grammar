// [tool_1 compose] steps that build model prompts. Each prompt is built only from the
// representations present in the state just before the model step.
import { describeMap, getIdea, ROOT_ID } from '../shared/ideaMap.js';
import { distanceBand } from '../shared/distance.js';

export const INITIAL_IDEA_COUNT = 5;

export const IDEATOR_SYSTEM =
  'You are model_1, a creative design ideation partner. You propose concrete, distinct design ideas. ' +
  'Each idea has a short title (at most 8 words) and a description of 2-3 sentences that says what it is ' +
  'and how it addresses the design task. Respond only with the requested JSON.';

/** Process 1: design_task -> initialization_prompt */
export function composeInitializationPrompt(designTask) {
  return [
    `Design task:\n"""${designTask}"""`,
    '',
    `Generate ${INITIAL_IDEA_COUNT} initial design ideas for this task.`,
    'Make them diverse: vary the mechanism, the user group served, and the technology involved.',
    'Avoid generic ideas; each should be specific enough to sketch.',
  ].join('\n');
}

export const CREATION_REQUESTS = {
  novel: 'an idea that is clearly different from every idea already on the map, exploring an uncovered direction',
  practical: 'a practical, feasible idea that could be built soon with existing technology and modest resources',
  wildcard: 'a bold, unconventional "wildcard" idea that may seem surprising but still addresses the task',
};

/** Process 2: idea_map + design_task + new_creation_request -> new_creation_prompt */
export function composeNewCreationPrompt(designTask, ideaMap, request) {
  const kind = CREATION_REQUESTS[request];
  if (!kind) throw new Error(`Unknown creation request: ${request}`);
  return [
    `Design task:\n"""${designTask}"""`,
    '',
    'Ideas already on the idea map:',
    describeMap(ideaMap) || '(none yet)',
    '',
    `Generate exactly 1 new standalone idea: ${kind}.`,
    'It must not duplicate or merely rephrase any existing idea.',
  ].join('\n');
}

/** Turn target_distance (0..1) into an instruction the model can follow. */
export function distanceInstruction(d) {
  const band = distanceBand(d);
  if (band === 'near') {
    return 'NEAR: a close variation. Keep the source idea\'s core mechanism and purpose; change one significant aspect (form, user group, context or feature).';
  }
  if (band === 'medium') {
    return 'MEDIUM: an analogical transfer. Keep the underlying principle of the source idea but realise it through a different mechanism, often borrowed from another domain.';
  }
  return 'FAR: a distant analogy. Take only an abstract relational structure from the source idea and apply it in a very different way, drawing on a remote domain, so that the result shares little surface similarity with the source.';
}

/** Process 4: idea_map + ai_source + target_distance -> analogy_prompt */
export function composeAnalogyPrompt(ideaMap, sourceId, targetDistance) {
  const source = getIdea(ideaMap, sourceId);
  if (!source) throw new Error(`Unknown source idea: ${sourceId}`);
  const task = getIdea(ideaMap, ROOT_ID)?.description ?? '';
  const sourceText = source.origin === 'root'
    ? `the design task itself: ${source.description}`
    : `"${source.title}": ${source.description}`;
  return [
    `Design task:\n"""${task}"""`,
    '',
    'Ideas already on the idea map:',
    describeMap(ideaMap) || '(none yet)',
    '',
    `Source idea: ${sourceText}`,
    '',
    `Derive exactly 1 new idea from the source idea at a conceptual distance of ${targetDistance.toFixed(2)} on a scale from 0 (nearly identical) to 1 (very far).`,
    distanceInstruction(targetDistance),
    'The new idea must still address the design task and must not duplicate an existing idea.',
  ].join('\n');
}

// ---- model_2: translate ideas to vectors -------------------------------------------------

export const SEMANTIC_DIMENSIONS = [
  'physical object (0) vs. digital/software (1)',
  'individual use (0) vs. social/community (1)',
  'low-tech (0) vs. high-tech (1)',
  'incremental improvement (0) vs. radical change (1)',
  'utilitarian (0) vs. playful/emotional (1)',
  'manual/user effort (0) vs. automated (1)',
  'local scale (0) vs. global scale (1)',
  'immediate/short-term (0) vs. long-term (1)',
  'product (0) vs. service/process/policy (1)',
  'low cost (0) vs. high cost (1)',
  'private (0) vs. public/shared space (1)',
  'conventional for the domain (0) vs. borrowed from a distant domain (1)',
];

export const EMBEDDER_SYSTEM =
  'You are model_2, a careful semantic rater. You translate design ideas into numeric vectors by rating each ' +
  'idea on fixed semantic dimensions. Ratings are numbers between 0 and 1. Rate each idea on its own ' +
  'merits and be consistent. Respond only with the requested JSON.';

/** Prompt for model_2 translate: ideas -> idea_vectors* */
export function composeEmbeddingPrompt(ideas) {
  return [
    'Dimensions (rate 0..1 for each, in this order):',
    ...SEMANTIC_DIMENSIONS.map((d, i) => `${i + 1}. ${d}`),
    '',
    'Ideas:',
    ...ideas.map((idea, i) => `Idea ${i + 1}: "${idea.title}": ${idea.description}`),
    '',
    `Return one vector of ${SEMANTIC_DIMENSIONS.length} numbers per idea, in the same order as the ideas.`,
  ].join('\n');
}
