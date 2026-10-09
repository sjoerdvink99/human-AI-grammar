// One prompt per model operation in the design. Each builds only from the
// representations present in the state that precedes it.
import { callModel as defaultCallModel } from './model.js';

let callModel = defaultCallModel;
/** Test hook: replace the provider. */
export function setProvider(fn) {
  callModel = fn;
}

/** Strip wrappers models sometimes add (code fences, surrounding quotes, preambles). */
export function cleanText(raw) {
  let t = String(raw ?? '').trim();
  const fence = t.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  if (fence) t = fence[1].trim();
  if (/^".*"$/s.test(t) && !t.slice(1, -1).includes('"')) t = t.slice(1, -1);
  return t;
}

/** r12 validation: a short label, at most 4 words / 32 chars, no trailing punctuation. */
export function validateLabel(raw, instruction = '') {
  let t = cleanText(raw).split('\n')[0].replace(/^(label|name)\s*:\s*/i, '');
  t = t.replace(/["'`*_]/g, '').replace(/[.:;,!?]+$/, '').trim();
  let words = t.split(/\s+/).filter(Boolean).slice(0, 4);
  if (!words.length) words = String(instruction).split(/\s+/).filter(Boolean).slice(0, 3);
  let label = words.join(' ');
  if (label.length > 32) label = label.slice(0, 32).trim();
  return label ? label[0].toUpperCase() + label.slice(1) : 'Modifier';
}

/** P1 [model generate]~ : (r1 document) + (r2 prompt) -> (r3 generated text) */
export async function generateText(documentText, prompt) {
  if (!prompt || !prompt.trim()) throw new Error('Prompt is empty');
  const system =
    'You are a writing assistant embedded in a text editor. You write text that the writer may paste into their document. ' +
    'Output only the requested text: no preamble, no explanation, no markdown headings or code fences unless asked.';
  const user =
    `<document>\n${documentText || '(empty document)'}\n</document>\n\n` +
    `<request>\n${prompt.trim()}\n</request>\n\nWrite the requested text.`;
  const text = cleanText(await callModel(user, { system }));
  if (!text) throw new Error('Model returned empty text');
  return text;
}

/** P5/P6 [model modify]~ : (r9 selected variation) + (r10 / r13 instruction) -> (r11 new variation) */
export async function modifyVariation(variationText, instruction, documentText = '') {
  if (!instruction || !instruction.trim()) throw new Error('Instruction is empty');
  const system =
    'You rewrite a passage of a document according to an instruction. The passage will be substituted back into the document in place, ' +
    'so it must fit the surrounding text. If the passage is a fragment, return a fragment that slots into the same place: ' +
    'do not repeat words that come before or after it in the document. Output only the rewritten passage: no preamble, quotes, or explanation.';
  const user =
    (documentText ? `<document_context>\n${documentText}\n</document_context>\n\n` : '') +
    `<passage>\n${variationText}\n</passage>\n\n<instruction>\n${instruction.trim()}\n</instruction>\n\nRewritten passage:`;
  const text = cleanText(await callModel(user, { system }));
  if (!text) throw new Error('Model returned empty text');
  return text;
}

/** P5 [model generate]~ : (r10 instruction) -> (r12 label) */
export async function labelInstruction(instruction) {
  if (!instruction || !instruction.trim()) throw new Error('Instruction is empty');
  const system =
    'You name reusable text-editing instructions for a button in a writing tool. Reply with only the button label: ' +
    '1 to 3 words, Title Case, no punctuation, no quotes.';
  const raw = await callModel(`Instruction: ${instruction.trim()}\n\nButton label:`, { system });
  return validateLabel(raw, instruction);
}
