// Model operations from the design. One prompt per operation, each built only from the
// representations in the state that precedes it. model_1 and model_2 are separate roles
// with separate prompts and configurations (MODEL_1 / MODEL_2 env vars).
import { callModel } from './llm.js';
import { locateSpans } from './tools.js';

const MODEL_1 = process.env.MODEL_1 || undefined; // CLI default model
const MODEL_2 = process.env.MODEL_2 || 'haiku';   // a lighter model for the embedding role

const rubricText = (rubric) =>
  `Rubric: ${rubric.title}\nTask: ${rubric.task || ''}\n` +
  rubric.criteria
    .map((c) => `- [${c.id}] ${c.name} (max ${c.maxScore}): ${c.description}` +
      (c.levels?.length ? '\n' + c.levels.map((l) => `    ${l.score}: ${l.descriptor}`).join('\n') : ''))
    .join('\n');

// ---------- Process 1: [model_1 decompose]~ rubric -> considerations ----------
export async function decomposeRubric(rubric) {
  const schema = {
    type: 'object',
    properties: {
      considerations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            criterionId: { type: 'string' },
            text: { type: 'string', description: 'One concrete, observable thing a grader checks in an essay' },
          },
          required: ['criterionId', 'text'],
        },
      },
    },
    required: ['considerations'],
  };
  const out = await callModel({
    model: MODEL_1,
    schema,
    system:
      'You help teachers grade essays. Decompose each rubric criterion into 2-4 specific, observable ' +
      'considerations a grader would look for in an essay. Each consideration is one short imperative ' +
      'sentence (max 18 words), checkable against the essay text. Use the criterion ids exactly as given.',
    prompt: rubricText(rubric),
  });
  const ids = new Set(rubric.criteria.map((c) => c.id));
  const counters = {};
  return out.considerations
    .filter((c) => ids.has(c.criterionId) && c.text?.trim())
    .map((c) => {
      counters[c.criterionId] = (counters[c.criterionId] || 0) + 1;
      return { id: `${c.criterionId}.${counters[c.criterionId]}`, criterionId: c.criterionId, text: c.text.trim() };
    });
}

// ---------- Process 1: [model_1 extract] considerations + essay -> evidence_spans ----------
export async function extractEvidence(considerations, essay) {
  const schema = {
    type: 'object',
    properties: {
      spans: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            considerationId: { type: 'string' },
            quote: { type: 'string', description: 'Exact verbatim substring of the essay' },
            stance: { type: 'string', enum: ['meets', 'partial', 'misses'] },
            note: { type: 'string', description: 'Max 15 words: why this span is evidence' },
          },
          required: ['considerationId', 'quote', 'stance', 'note'],
        },
      },
    },
    required: ['spans'],
  };
  const out = await callModel({
    model: MODEL_1,
    schema,
    system:
      'You extract evidence from a student essay. For each consideration, copy the passages of the essay ' +
      'that are evidence for or against it. Quotes MUST be exact, verbatim substrings of the essay ' +
      '(one sentence or clause, no ellipses, no paraphrase). Use 0-3 spans per consideration. ' +
      'stance: meets = the span satisfies the consideration, partial = partly, misses = it shows a shortcoming.',
    prompt:
      'Considerations:\n' + considerations.map((c) => `- [${c.id}] ${c.text}`).join('\n') +
      `\n\nEssay "${essay.title}":\n<<<\n${essay.text}\n>>>`,
  });
  const valid = new Set(considerations.map((c) => c.id));
  const raw = out.spans.filter((s) => valid.has(s.considerationId));
  return locateSpans(essay.text, raw).map((s) => ({ ...s, essayId: essay.id }));
}

// ---------- Process 3: [model_2 translate] essays -> embeddings ----------
// No embedding endpoint is available through the CLI, so model_2 maps each essay onto a fixed set
// of interpretable dimensions; the resulting vectors are compared with cosine similarity (tool_2).
export const EMBEDDING_DIMENSIONS = [
  'clarity of thesis', 'strength of argument', 'use of concrete evidence', 'use of statistics or data',
  'personal anecdote', 'addresses counterarguments', 'logical organization', 'paragraph structure',
  'transitions between ideas', 'introduction quality', 'conclusion quality', 'vocabulary sophistication',
  'sentence variety', 'grammar and mechanics accuracy', 'formal register', 'emotional appeal',
  'focus on students', 'focus on teachers or staff', 'focus on families or community', 'focus on cost or economics',
  'focus on learning outcomes', 'position in favor of the prompt', 'position against the prompt', 'length and development',
];

export async function embedEssays(essays) {
  const schema = {
    type: 'object',
    properties: {
      embeddings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            essayId: { type: 'string' },
            vector: { type: 'array', items: { type: 'number' } },
          },
          required: ['essayId', 'vector'],
        },
      },
    },
    required: ['embeddings'],
  };
  const out = await callModel({
    model: MODEL_2,
    schema,
    system:
      'You are an essay encoder. For each essay output a vector of exactly ' + EMBEDDING_DIMENSIONS.length +
      ' numbers between 0 and 1, one per dimension in the given order, rating how strongly the essay ' +
      'exhibits that dimension. Be consistent across essays. Output nothing but the vectors.',
    prompt:
      'Dimensions (in order):\n' + EMBEDDING_DIMENSIONS.map((d, i) => `${i + 1}. ${d}`).join('\n') +
      '\n\nEssays:\n' + essays.map((e) => `[${e.id}]\n<<<\n${e.text}\n>>>`).join('\n\n'),
  });
  const n = EMBEDDING_DIMENSIONS.length;
  const byId = new Map(out.embeddings.map((e) => [e.essayId, e.vector]));
  return essays.map((e) => {
    const v = byId.get(e.id);
    if (!Array.isArray(v) || v.length !== n) throw new Error(`model_2 returned an invalid vector for ${e.id}`);
    return { essayId: e.id, vector: v.map((x) => Math.min(1, Math.max(0, Number(x) || 0))) };
  });
}

// ---------- Process 4: [model_1 generate]~ current + baseline -> comparison ----------
export async function generateComparison(currentEssay, baselineEssay) {
  const schema = {
    type: 'object',
    properties: { comparison: { type: 'string' } },
    required: ['comparison'],
  };
  const out = await callModel({
    model: MODEL_1,
    schema,
    system:
      'You help a teacher grade consistently by comparing a student essay with a baseline essay the ' +
      'teacher has already judged. In 120-200 words of plain prose (short paragraphs, or "- " bullets), ' +
      'state where the current essay is stronger, where it is weaker, and where they are similar. ' +
      'Refer to concrete passages. Do not assign a grade.',
    prompt:
      `Baseline essay "${baselineEssay.title}":\n<<<\n${baselineEssay.text}\n>>>\n\n` +
      `Current essay "${currentEssay.title}":\n<<<\n${currentEssay.text}\n>>>`,
  });
  return out.comparison.trim();
}

// ---------- Process 6: [model_1 generate]~ snippets + request + passages -> feedback_drafts ----------
export async function generateFeedbackDrafts({ essaySnippets, rubricSnippets, feedbackRequest, requestLabel, retrievedPassages }) {
  const schema = {
    type: 'object',
    properties: {
      drafts: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 3 },
    },
    required: ['drafts'],
  };
  const out = await callModel({
    model: MODEL_1,
    schema,
    system:
      'You draft feedback comments a teacher can give to a student about their essay. Write exactly 3 ' +
      'alternative drafts, each 2-4 sentences, addressed to the student ("you"), specific to the quoted ' +
      'essay text, tied to the rubric text, and grounded in the course materials where relevant. ' +
      'The drafts should differ in approach. Follow the requested feedback type.',
    prompt:
      `Feedback type: ${feedbackRequest} — ${requestLabel}\n\n` +
      'Essay excerpts:\n' + essaySnippets.map((s) => `- "${s}"`).join('\n') +
      '\n\nRubric excerpts:\n' + (rubricSnippets.length ? rubricSnippets.map((s) => `- "${s}"`).join('\n') : '(none)') +
      '\n\nCourse materials:\n' +
      (retrievedPassages.length ? retrievedPassages.map((p) => `[${p.title}] ${p.text}`).join('\n\n') : '(none)'),
  });
  return out.drafts.map((d) => String(d).trim()).filter(Boolean);
}
