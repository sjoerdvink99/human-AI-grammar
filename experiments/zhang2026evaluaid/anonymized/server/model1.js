// model_1 operations: decompose (P1), extract (P1), generate (P4), generate (P6).
// One prompt per operation, built only from the representations in the preceding state.
import { callModel } from './model.js';
import { locateQuote } from './tools.js';

const MAX_DOC_CHARS = 30_000;

/** P1 [model_1 decompose]~ : r1 rubric + r2 documents* -> r3 aspects* */
export async function decomposeAspects(rubric, documents) {
  const system =
    'You help reviewers evaluate a pool of documents against a rubric. ' +
    'Decompose each rubric criterion into concrete, answerable review questions ' +
    'that a reviewer can check against the text of any document in the pool.';
  const prompt = [
    `Rubric: ${rubric.title}`,
    ...rubric.criteria.map((c) => `- [${c.id}] ${c.name}: ${c.description}`),
    '',
    `The pool contains ${documents.length} documents. Titles and openings:`,
    ...documents.map((d) => `- ${d.title}: ${d.text.slice(0, 400).replace(/\s+/g, ' ')}…`),
    '',
    'Write 2 or 3 review questions per criterion. Each question must reference its criterion id.',
  ].join('\n');
  const schema = {
    type: 'object',
    properties: {
      aspects: {
        type: 'array',
        items: {
          type: 'object',
          properties: { criterionId: { type: 'string' }, question: { type: 'string' } },
          required: ['criterionId', 'question'],
        },
      },
    },
    required: ['aspects'],
  };
  const out = await callModel({ role: 'model_1', system, prompt, schema });
  const valid = new Set(rubric.criteria.map((c) => c.id));
  const aspects = (out.aspects || [])
    .filter((a) => valid.has(a.criterionId) && typeof a.question === 'string' && a.question.trim())
    .map((a, i) => ({ id: `a${i + 1}`, criterionId: a.criterionId, question: a.question.trim() }));
  if (!aspects.length) throw new Error('Decomposition produced no valid aspects');
  return aspects;
}

/** P1 [model_1 extract] : r3 aspects* + r2 documents* -> r4 evidence* (verbatim spans only) */
export async function extractEvidence(aspects, document) {
  const system =
    'You extract evidence for review questions. Copy passages VERBATIM from the document: ' +
    'exact character-for-character substrings, one to three sentences each. Do not paraphrase. ' +
    'If the document contains no evidence for a question, return nothing for it.';
  const prompt = [
    'Review questions:',
    ...aspects.map((a) => `- [${a.id}] ${a.question}`),
    '',
    `Document "${document.title}":`,
    '"""',
    document.text.slice(0, MAX_DOC_CHARS),
    '"""',
    'Return up to 3 quotes per question id.',
  ].join('\n');
  const schema = {
    type: 'object',
    properties: {
      evidence: {
        type: 'array',
        items: {
          type: 'object',
          properties: { aspectId: { type: 'string' }, quote: { type: 'string' } },
          required: ['aspectId', 'quote'],
        },
      },
    },
    required: ['evidence'],
  };
  const out = await callModel({ role: 'model_1', system, prompt, schema });
  const valid = new Set(aspects.map((a) => a.id));
  const spans = [];
  for (const e of out.evidence || []) {
    if (!valid.has(e.aspectId)) continue;
    const loc = locateQuote(document.text, e.quote); // enforce "selection": must point into r2
    if (!loc) continue;
    spans.push({ docId: document.id, aspectId: e.aspectId, quote: document.text.slice(loc.start, loc.end), ...loc });
  }
  return spans;
}

/** P4 [model_1 generate]~ : r5 document + r9 passage -> r14 explanation */
export async function explainPassage(document, passage) {
  const system =
    'You help a reviewer understand a passage of a document they are reviewing. ' +
    'Explain what the passage claims, how it fits the rest of the document, and what a careful ' +
    'reviewer should check or question about it. Be concise (120-200 words), plain prose.';
  const prompt = [
    `Document "${document.title}":`, '"""', document.text.slice(0, MAX_DOC_CHARS), '"""', '',
    'Passage selected by the reviewer:', '"""', passage, '"""',
  ].join('\n');
  const schema = { type: 'object', properties: { explanation: { type: 'string' } }, required: ['explanation'] };
  const out = await callModel({ role: 'model_1', system, prompt, schema });
  if (!out.explanation?.trim()) throw new Error('Empty explanation');
  return out.explanation.trim();
}

/** P6 [model_1 generate]~ : r17 strengths* + r18 weaknesses* + r19 recommendation + r20 exemplars* -> r21 drafts* */
export async function draftReviews({ strengths, weaknesses, recommendation, exemplars }) {
  const system =
    'You draft peer reviews. Base every statement only on the strengths and weaknesses the ' +
    'reviewer marked; do not invent new claims about the document. Match the structure and tone ' +
    'of the example reviews, and make the text consistent with the recommendation.';
  const prompt = [
    `Recommendation: ${recommendation}`, '',
    'Strengths marked by the reviewer:', ...(strengths.length ? strengths.map((s) => `- "${s}"`) : ['- (none)']), '',
    'Weaknesses marked by the reviewer:', ...(weaknesses.length ? weaknesses.map((s) => `- "${s}"`) : ['- (none)']), '',
    'Example reviews:', ...exemplars.map((e, i) => `--- Example ${i + 1} (${e.recommendation}) ---\n${e.text}`), '',
    'Write 3 distinct candidate drafts (differing in emphasis and length), each 150-300 words.',
  ].join('\n');
  const schema = {
    type: 'object',
    properties: { drafts: { type: 'array', items: { type: 'string' } } },
    required: ['drafts'],
  };
  const out = await callModel({ role: 'model_1', system, prompt, schema });
  const drafts = (out.drafts || []).map((d) => String(d).trim()).filter(Boolean);
  if (!drafts.length) throw new Error('No drafts generated');
  return drafts.slice(0, 3);
}
