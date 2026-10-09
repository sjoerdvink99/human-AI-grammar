// [model …] steps. One prompt per operation, built only from the representations in the preceding state.

import { callModel } from './model.js';
import { CONCEPT_IDS, EXPRESSIONS } from './data/concepts.js';
import { DENSITIES, validateConcepts, validateLearningContents, validatePartText, validateExpression } from './validate.js';

const SYSTEM = 'You are an early-childhood learning designer helping families read picture books together with a social reading robot. Always answer with JSON that matches the given schema.';
const j = (x) => JSON.stringify(x, null, 1);

/** Run a model call; if the output fails validation, retry once with the error message. */
async function withValidation(label, system, prompt, schema, validate) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was rejected: ${lastErr.message}. Fix this and answer again.`;
    const out = await callModel({ system, prompt: p, schema, label });
    try { return validate(out); } catch (e) { lastErr = e; }
  }
  throw new Error(`${label}: ${lastErr.message}`);
}

const componentSchema = (types) => ({
  type: 'object',
  properties: { type: { type: 'string', enum: types }, text: { type: 'string' }, expected_answer: { type: 'string' } },
  required: ['type', 'text', 'expected_answer'],
});
const contentsSchema = (concepts, types) => ({
  type: 'object',
  properties: {
    learning_contents: {
      type: 'array',
      items: {
        type: 'object',
        properties: { page: { type: 'integer' }, concept: { type: 'string', enum: concepts }, components: { type: 'array', items: componentSchema(types) } },
        required: ['page', 'concept', 'components'],
      },
    },
  },
  required: ['learning_contents'],
});

/** Process 1, [model select]: generation_request_1 → concepts_1* (from the fixed concept set). */
export async function selectConcepts(generationRequest) {
  const { settings } = generationRequest;
  const prompt = `Choose the learning concepts this book is best suited to teach.

Book: "${generationRequest.book.title}"
Pages (text and illustration):
${j(generationRequest.pages)}

Child age: ${settings.childAge}
Preferred domain: ${settings.domain} (prefer concepts from this domain, but only if the book genuinely supports them)
Choose between 1 and ${settings.maxConcepts} concepts.

You may only choose ids from this fixed concept set:
${j(generationRequest.conceptSet)}

Return the chosen concept ids, most relevant first, each with a one-sentence reason.`;
  const schema = {
    type: 'object',
    properties: { concepts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', enum: CONCEPT_IDS }, reason: { type: 'string' } }, required: ['id', 'reason'] } } },
    required: ['concepts'],
  };
  return withValidation('select concepts', SYSTEM, prompt, schema, (out) =>
    // ids outside the fixed set are dropped; fails (and retries) only if none remain
    validateConcepts(out.concepts.map((c) => c.id).filter((id) => CONCEPT_IDS.includes(id)), settings.maxConcepts));
}

/** Process 1, [model generate]~: generation_request_1 + concepts_1 → learning_contents_1*. */
export async function generateLearningContents(generationRequest, concepts, book) {
  const { settings, framework } = generationRequest;
  const types = framework.componentTypes.map((t) => t.type);
  const prompt = `${generationRequest.instructions}

Create learning contents for the picture book "${generationRequest.book.title}" for a ${settings.childAge}-year-old child.

Pedagogical framework: ${framework.name} — ${framework.description}
Each learning content has one component of each of these types, in this order:
${framework.componentTypes.map((t) => `- ${t.type} (${t.label}): ${t.guidance}`).join('\n')}

Concepts to teach (use only these ids; spread them across the book): ${j(generationRequest.conceptSet.filter((c) => concepts.includes(c.id)))}

How many pages get a learning content: ${DENSITIES[settings.density]}. At most one learning content per page, only on pages where the concept is visible or happens.

Pages (text and illustration description):
${j(generationRequest.pages)}

Each component text is what is said aloud to the child: 1–2 short sentences, under 200 characters.
For questions give a short expected_answer; otherwise expected_answer is "".`;
  return withValidation('generate learning contents', SYSTEM, prompt, contentsSchema(concepts, types), (out) =>
    validateLearningContents(out.learning_contents, { book, concepts, framework, age: settings.childAge }));
}

/** Process 3, [model modify]~: regeneration_request_1 → learning_contents_2* (only the selected parts change). */
export async function regenerateParts(request, learningContents) {
  const prompt = `Rewrite only the selected parts of these learning contents for a picture book. Write a fresh alternative for each target that keeps its type, page and concept, fits with the other parts on the same page, and is different from the current text.

Book "${request.book.title}":
${j(request.book.pages)}

Concepts: ${j(request.concepts)}

All learning contents (for context; child age ${learningContents[0]?.age}):
${j(learningContents.map(({ page, concept, components }) => ({ page, concept, components: components.map(({ id, type, text }) => ({ id, type, text })) })))}

Targets to rewrite:
${j(request.targets)}

Each new text is said aloud to the child: 1–2 short sentences, under 200 characters.`;
  const ids = request.targets.map((t) => t.id);
  const schema = {
    type: 'object',
    properties: { parts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string', enum: ids }, text: { type: 'string' }, expected_answer: { type: 'string' } }, required: ['id', 'text', 'expected_answer'] } } },
    required: ['parts'],
  };
  return withValidation('regenerate parts', SYSTEM, prompt, schema, (out) => {
    const byId = new Map(out.parts.map((p) => [p.id, p]));
    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length) throw new Error(`missing rewritten parts ${missing.join(', ')}`);
    return learningContents.map((lc) => ({
      ...lc,
      components: lc.components.map((c) => {
        const p = byId.get(c.id);
        return p ? { ...c, text: validatePartText(p.text), expected_answer: String(p.expected_answer || '').trim() } : c;
      }),
    }));
  });
}

/** Process 4, [model modify]~: concept_request_1 → learning_contents_2* aligned with the new concepts. */
export async function modifyForConcepts(request, learningContents, book, framework) {
  const types = framework.componentTypes.map((t) => t.type);
  const conceptIds = request.concepts.map((c) => c.id);
  const age = learningContents[0]?.age ?? 5;
  const prompt = `The parent changed the concepts these learning contents should teach. Revise the learning contents so that every one teaches one of the new concepts. Keep parts that already fit unchanged, rewrite parts that do not, drop pages that cannot support any new concept, and add pages where a new concept is clearly visible. Keep the same framework component types (${types.join(', ')}), one of each per learning content, for a ${age}-year-old.

New concepts (use only these ids): ${j(request.concepts)}

Book "${request.book.title}":
${j(request.book.pages)}

Current learning contents:
${j(learningContents.map(({ page, concept, components }) => ({ page, concept, components: components.map(({ type, text, expected_answer }) => ({ type, text, expected_answer })) })))}

Each component text is said aloud to the child: 1–2 short sentences, under 200 characters.`;
  return withValidation('modify for concepts', SYSTEM, prompt, contentsSchema(conceptIds, types), (out) =>
    validateLearningContents(out.learning_contents, { book, concepts: conceptIds, framework, age }));
}

/** Process 7, [model select]: current_robot_component_1 → robot_expression_1 (fixed set). */
export async function selectRobotExpression(component) {
  const prompt = `A friendly reading robot with an animated face is about to say this to a young child while reading a picture book together.

Part type: ${component.type}
Text: "${component.text}"

Choose the facial expression the robot should show while saying it, from: ${EXPRESSIONS.join(', ')}.`;
  const schema = { type: 'object', properties: { expression: { type: 'string', enum: EXPRESSIONS } }, required: ['expression'] };
  const out = await callModel({ system: SYSTEM, prompt, schema, label: 'select expression' });
  return validateExpression(out.expression);
}
