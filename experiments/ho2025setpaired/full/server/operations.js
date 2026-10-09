// [model …] operations. One prompt per operation, built only from that step's input state.
import { callModel } from './model.js';
import { findFramework, EXPRESSIONS } from './data.js';
import { validateConcepts, validateLearningContents, validateRegeneration, validateLearningContent, validateExpression } from './validate.js';

const json = (o) => JSON.stringify(o, null, 2);

const SHARED_RULES = `Rules for all child-facing text:
- Simple words for the grade (K = age 5-6, 1 = age 6-7, 2 = age 7-8).
- The text is spoken aloud, so use no emoji, markdown, or unreadable symbols.
- Be accurate, warm, and kind. Stay grounded in the page.
- question at most 25 words; exactly 3 choices of at most 8 words, exactly one correct; answerIndex is the 0-based index of the correct choice (do not always put it first);
  explanation 1-3 sentences, at most 50 words; motivation one line, at most 20 words.`;

/** P1 [model select]: generation_request_1 → concepts_1* */
export async function selectConcepts(generationRequest) {
  const { pages, framework, settings, book } = generationRequest;
  const prompt = `${generationRequest.instructions}

TASK: For each page of the storybook "${book.title}", select the ONE educational concept from the framework that this page can best teach for grade ${settings.grade}, subject ${settings.subject}. Try to vary concepts across pages when the pages allow it.

FRAMEWORK CONCEPTS (use only these ids):
${json(framework.concepts)}

PAGES (text and a description of the illustration):
${json(pages)}

Return JSON: {"concepts": [{"page": <page number>, "conceptId": "<id from the framework>", "reason": "<one short sentence>"}]} with exactly one entry per page (pages 0 to ${pages.length - 1}).`;
  const fw = findFramework(settings.grade, settings.subject);
  return callModel(prompt, (o) => validateConcepts(o, pages.length, fw), { label: 'select concepts', retries: 2 });
}

/** P1 [model generate]~: generation_request_1 + concepts_1* → learning_contents_1* */
export async function generateLearningContents(generationRequest, concepts) {
  const { pages, framework, settings, book } = generationRequest;
  const byId = Object.fromEntries(framework.concepts.map((c) => [c.id, c]));
  const plan = pages.map((p) => ({ ...p, concept: byId[concepts.find((c) => c.page === p.page).conceptId] }));
  const prompt = `${generationRequest.instructions}

TASK: Create the learning activity for every page of "${book.title}" (grade ${settings.grade}, subject ${settings.subject}). Each page has its assigned concept.

PAGES WITH CONCEPTS:
${json(plan)}

Return JSON: {"pages": [{"page": <n>, "question": "...", "choices": ["...", "...", "..."], "answerIndex": <0-2>, "explanation": "...", "motivation": "..."}]} with one entry per page (pages 0 to ${pages.length - 1}).`;
  return callModel(prompt, (o) => validateLearningContents(o, concepts), { label: 'generate contents', retries: 2 });
}

/** P3 [model modify]~: regeneration_request_1 → learning_contents_2 (one page, selected components replaced) */
export async function regenerateContent(req) {
  const fields = [];
  if (req.components.includes('quiz')) fields.push('"question": "...", "choices": ["...", "...", "..."], "answerIndex": <0-2>');
  if (req.components.includes('explanation')) fields.push('"explanation": "..."');
  if (req.components.includes('motivation')) fields.push('"motivation": "..."');
  const prompt = `You revise one page of a learning activity for shared storybook reading with a young child and a social robot.

BOOK: "${req.book.title}", page ${req.page}
PAGE TEXT: ${req.text}
ILLUSTRATION: ${req.illustration}
CONCEPT (grade ${req.concept.grade}, ${req.concept.subject}): ${req.concept.name}: ${req.concept.description}

CURRENT ACTIVITY (the parent asked for a new version of: ${req.components.join(', ')}):
${json(req.current)}

Write a NEW, clearly different version of only these components: ${req.components.join(', ')}. Keep it consistent with the parts that are not being regenerated.
${SHARED_RULES}

Return JSON with only these fields: {${fields.join(', ')}}`;
  return callModel(prompt, (o) => validateRegeneration(o, req.components, req.current), { label: 'regenerate', retries: 2 });
}

/** P4 [model modify]~: concept_request_1 → learning_contents_2 (one page, new concept) */
export async function changeConcept(req) {
  const prompt = `You rewrite one page of a learning activity for shared storybook reading with a young child and a social robot, because the parent chose a different educational concept.

BOOK: "${req.book.title}", page ${req.page}
PAGE TEXT: ${req.text}
ILLUSTRATION: ${req.illustration}
NEW CONCEPT (grade ${req.concept.grade}, ${req.concept.subject}): ${req.concept.name}: ${req.concept.description}
${req.previous ? `PREVIOUS ACTIVITY (for a different concept; do not reuse it):\n${json(req.previous)}` : ''}

Create a new question, answer choices, explanation, and motivation that teach the NEW concept using this page.
${SHARED_RULES}

Return JSON: {"question": "...", "choices": ["...", "...", "..."], "answerIndex": <0-2>, "explanation": "...", "motivation": "..."}`;
  return callModel(prompt, (o) => validateLearningContent(o, req.page, req.concept.id), { label: 'change concept', retries: 2 });
}

/** P7 [model select]: current_robot_component_1 → robot_expression_1 */
const expressionCache = new Map();
export async function selectExpression(component) {
  const key = `${component.component}|${component.text}`;
  if (expressionCache.has(key)) return expressionCache.get(key);
  const prompt = `A friendly social robot is about to say the following to a young child during storybook reading.

COMPONENT TYPE: ${component.component}
TEXT: ${component.text}

Choose the robot's facial expression that best fits this moment. Allowed values: ${EXPRESSIONS.join(', ')}.
Return JSON: {"expression": "<one allowed value>"}`;
  const p = callModel(prompt, validateExpression, { label: 'select expression', retries: 1 });
  expressionCache.set(key, p);
  p.catch(() => expressionCache.delete(key));
  return p;
}
