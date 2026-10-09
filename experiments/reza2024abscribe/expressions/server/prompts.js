// One prompt per model operation in the design. Each is built only from the
// representations in the state that precedes the operation.
import { callModel } from './llm.js';

export function extractJson(raw) {
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = s.indexOf('{'), end = s.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Model did not return JSON');
  return JSON.parse(s.slice(start, end + 1));
}

function cleanText(t) {
  if (typeof t !== 'string') throw new Error('Model output missing "text"');
  t = t.replace(/^\s*["“]|["”]\s*$/g, '').trim();
  if (!t.trim()) throw new Error('Model returned empty text');
  if (t.length > 6000) throw new Error('Model output too long');
  return t;
}

async function withRetry(fn, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; }
  }
  throw last;
}

/** P1 [model generate]~ : document_1 + draft_prompt_1 -> draft_candidate_1 */
export function generateDraft({ document, draftPrompt }) {
  if (!draftPrompt?.trim()) throw new Error('draftPrompt is required');
  const system =
    'You are a writing assistant embedded in a text editor. You write new text that will be inserted into the ' +
    "user's document at the position marked <<CURSOR>>. Follow the user's request, match the tone and style of the " +
    'surrounding document, and do not repeat text that is already there. ' +
    'Respond with ONLY a JSON object: {"text": "<the text to insert>"} and nothing else.';
  const prompt = `<document>\n${document || '(empty document)'}\n</document>\n\n<request>\n${draftPrompt}\n</request>`;
  return withRetry(async () => ({ text: cleanText(extractJson(await callModel({ system, prompt })).text) }));
}

/** P5/P6 [model modify]~ : document + variations + target_text + instruction -> generated_variation */
export function modifyText({ document, variations, target, instruction }) {
  if (!target?.trim()) throw new Error('target is required');
  if (!instruction?.trim()) throw new Error('instruction is required');
  const system =
    'You rewrite one passage of a document according to an instruction. The passage sits in the document where it ' +
    'is marked [[FIELD]]. Other existing versions of the passage are listed for reference; produce a new version that ' +
    'differs from them. Keep the rewrite a drop-in replacement for the passage: it must read naturally in context. ' +
    'Respond with ONLY a JSON object: {"text": "<the rewritten passage>"} and nothing else.';
  const others = (variations || []).filter(v => v !== target).map((v, i) => `${i + 1}. ${v}`).join('\n') || '(none)';
  const prompt =
    `<document>\n${document}\n</document>\n\n<existing_versions>\n${others}\n</existing_versions>\n\n` +
    `<target>\n${target}\n</target>\n\n<instruction>\n${instruction}\n</instruction>`;
  return withRetry(async () => ({ text: cleanText(extractJson(await callModel({ system, prompt })).text) }));
}

/** P5 [model generate]~ : modifier_instruction_1 -> modifier_label_1 */
export function generateLabel({ instruction }) {
  if (!instruction?.trim()) throw new Error('instruction is required');
  const system =
    'You name reusable text-rewriting commands. Given an instruction, produce a short button label of 1 to 3 words ' +
    '(Title Case, no punctuation, no quotes) that tells a writer what the button does. ' +
    'Respond with ONLY a JSON object: {"label": "<label>"} and nothing else.';
  return withRetry(async () => {
    const { label } = extractJson(await callModel({ system, prompt: `<instruction>\n${instruction}\n</instruction>` }));
    return { label: validateLabel(label) };
  });
}

export function validateLabel(label) {
  if (typeof label !== 'string') throw new Error('Model output missing "label"');
  const l = label.replace(/["'.!?:;]/g, '').trim();
  const words = l.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 3 || l.length > 30) throw new Error(`Label not 1-3 words: ${label}`);
  return l;
}
