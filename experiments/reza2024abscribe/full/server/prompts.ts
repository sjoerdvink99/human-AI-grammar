// One prompt per model operation in the design, each built only from the
// representations present in the state before that step.
import { callModel } from './model.js';

const TEXT_SCHEMA = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
  additionalProperties: false,
};
const LABEL_SCHEMA = {
  type: 'object',
  properties: { label: { type: 'string' } },
  required: ['label'],
  additionalProperties: false,
};

const clip = (s: string, n: number, fromEnd = false) =>
  s.length <= n ? s : fromEnd ? '…' + s.slice(-n) : s.slice(0, n) + '…';

/** Strip quotes/preambles a model sometimes wraps around text. */
export function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('Model returned no text');
  let t = raw.replace(/\r\n/g, '\n');
  t = t.replace(/^\s*(here(?:'s| is)[^:\n]*:\s*\n?)/i, '');
  const trimmed = t.trim();
  const q = trimmed.match(/^["“'](.*)["”']$/s);
  if (q && !q[1].includes('"')) t = q[1];
  if (!t.trim()) throw new Error('Model returned empty text');
  return t;
}

/** Labels are short: 1–4 words, ≤ 32 characters, no trailing punctuation. */
export function cleanLabel(raw: unknown, instruction: string): string {
  let l = typeof raw === 'string' ? raw : '';
  l = l.replace(/["“”'`*]/g, '').replace(/[.:;!]+$/, '').replace(/\s+/g, ' ').trim();
  if (!l) l = instruction.trim().split(/\s+/).slice(0, 3).join(' ');
  l = l.split(' ').slice(0, 4).join(' ');
  if (l.length > 32) l = l.slice(0, 31).trimEnd() + '…';
  return l.charAt(0).toUpperCase() + l.slice(1);
}

/** Process 1, [model generate]~: document + draft_prompt -> draft_candidate. */
export async function draftText(input: { before: string; after: string; prompt: string }): Promise<string> {
  const out = await callModel<{ text: string }>({
    system:
      'You are a writing assistant embedded in a text editor. You write text that will be inserted verbatim at the ' +
      "writer's cursor. Follow the writer's instruction, match the document's language, tone and formatting, and make " +
      'the text join smoothly with what comes before and after the cursor. Return only the text to insert in the "text" ' +
      'field: no quotes, no preamble, no commentary, and do not repeat surrounding text.',
    prompt:
      `<document_before_cursor>\n${clip(input.before, 4000, true)}\n</document_before_cursor>\n` +
      `<document_after_cursor>\n${clip(input.after, 1500)}\n</document_after_cursor>\n` +
      `<instruction>\n${input.prompt}\n</instruction>`,
    schema: TEXT_SCHEMA,
  });
  return cleanText(out.text);
}

/** Processes 5 and 6, [model modify]~: target_text + modifier_instruction -> generated_variation. */
export async function modifyText(input: {
  text: string;
  instruction: string;
  before: string;
  after: string;
}): Promise<string> {
  const out = await callModel<{ text: string }>({
    system:
      'You revise a single segment of a document. Apply the instruction to the segment and return the revised ' +
      'segment only, in the "text" field. The revision replaces the segment in place, so it must read naturally ' +
      'between the surrounding text, which you must not repeat or change. Keep leading/trailing whitespace ' +
      'conventions of the original segment. No quotes, no preamble, no explanations.',
    prompt:
      `<text_before>\n${clip(input.before, 1500, true)}\n</text_before>\n` +
      `<segment>\n${input.text}\n</segment>\n` +
      `<text_after>\n${clip(input.after, 800)}\n</text_after>\n` +
      `<instruction>\n${input.instruction}\n</instruction>`,
    schema: TEXT_SCHEMA,
  });
  return cleanText(out.text);
}

/** Process 5, [model generate]~: modifier_instruction -> modifier_label. */
export async function labelInstruction(input: { instruction: string }): Promise<string> {
  const out = await callModel<{ label: string }>({
    system:
      'You name reusable text-revision commands for buttons in a writing tool. Given a revision instruction, return a ' +
      'short descriptive button label of 1 to 4 words in Title Case (for example "More Formal", "Shorten", ' +
      '"Add Vivid Detail"). No quotes or punctuation.',
    prompt: `<instruction>\n${input.instruction}\n</instruction>`,
    schema: LABEL_SCHEMA,
  });
  return cleanLabel(out.label, input.instruction);
}
