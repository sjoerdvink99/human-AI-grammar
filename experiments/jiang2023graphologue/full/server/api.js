// One endpoint per model operation. Each composes its prompt (tool compose), calls the model,
// and validates the generative output before returning it.
import { callModel } from './llm.js';
import * as P from '../public/lib/prompts.js';
import { splitSentences, findAnnotationErrors, parseParagraph, sanitizeSummary, splitParagraphs } from '../public/lib/annotation.js';
import { extractJson, validateCorrections } from '../public/lib/json.js';

const str = (v, name, max = 20000) => {
  if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error(`"${name}" is required`), { status: 400 });
  if (v.length > max) throw Object.assign(new Error(`"${name}" is too long`), { status: 400 });
  return v;
};
const int = (v, name) => {
  if (!Number.isInteger(v) || v < 1) throw Object.assign(new Error(`"${name}" must be a positive integer`), { status: 400 });
  return v;
};

/** Strip code fences and leading "Here is ..." lines from free-text output. */
const cleanText = (t) => t.replace(/^```\w*\n?|```\s*$/g, '').trim();

/** @type {Record<string, (body:any) => Promise<any>>} */
export const handlers = {
  // process 1: [tool compose] -> [model generate]~
  async generate(b) {
    const prompt = P.composeInitialPrompt(str(b.question, 'question', 4000));
    const text = cleanText(await callModel(prompt));
    const paragraphs = splitParagraphs(text);
    if (!paragraphs.length) throw new Error('The model returned an empty response');
    return { annotated_paragraphs: paragraphs };
  },

  // process 2: [tool evaluate] -> [tool compose] -> [model modify]~ (validated JSON)
  async correct(b) {
    const para = str(b.annotated_paragraph, 'annotated_paragraph');
    const errors = findAnnotationErrors(para);
    if (!errors.length) return { corrected_sentences: [], annotation_errors: [] };
    const sentences = splitSentences(para);
    const prompt = P.composeCorrectionPrompt(para, sentences, errors);
    const raw = await callModel(prompt);
    let corrected = [];
    try { corrected = validateCorrections(extractJson(raw), sentences.length); } catch { corrected = []; }
    return { corrected_sentences: corrected, annotation_errors: errors };
  },

  // process 3: [tool compose] -> [model generate]~ ; summary validated against existing ids
  async summary(b) {
    const para = str(b.annotated_paragraph, 'annotated_paragraph');
    const ids = new Set(parseParagraph(para).entities.map((e) => e.id));
    const raw = cleanText(await callModel(P.composeSummaryPrompt(para)));
    return { annotated_summary: sanitizeSummary(raw, ids) };
  },

  // process 4: [tool compose] -> [model translate]~
  async outline(b) {
    const raw = cleanText(await callModel(P.composeOutlinePrompt(str(b.paragraph, 'paragraph'))));
    return { markdown_outline: raw };
  },

  // process 5: [tool compose] -> [model generate]~
  async node(b) {
    const request = b.request === 'examples' ? 'examples' : b.request === 'explain' ? 'explain' : null;
    if (!request) throw Object.assign(new Error('"request" must be "explain" or "examples"'), { status: 400 });
    const prompt = P.composeNodePrompt({
      response: str(b.response, 'response', 60000), sentence: str(b.sentence, 'sentence'), entity: str(b.entity, 'entity', 300),
      entityId: int(b.entity_id, 'entity_id'), request, nextId: int(b.next_id, 'next_id'),
    });
    return { node_expansion: splitParagraphs(cleanText(await callModel(prompt))).join(' ') };
  },

  // process 6: [tool compose] -> [model expand]~
  async expand(b) {
    const prompt = P.composeExpandPrompt({ response: str(b.response, 'response', 60000), paragraph: str(b.paragraph, 'paragraph'), nextId: int(b.next_id, 'next_id') });
    return { additional_sentences: splitParagraphs(cleanText(await callModel(prompt))).join(' ') };
  },

  // process 7: [tool compose] -> [model generate]~
  async 'add-paragraph'(b) {
    const prompt = P.composeAddParagraphPrompt({ question: str(b.question, 'question', 4000), response: str(b.response, 'response', 60000), nextId: int(b.next_id, 'next_id') });
    return { additional_paragraph: splitParagraphs(cleanText(await callModel(prompt))).join(' ') };
  },
};
