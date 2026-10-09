// Server side of each process in design.json. Names follow the design's identifiers (rN) and operations.
// Every model step = one compose function (the prompt, built only from the preceding state) + one callModel.
import { callModel } from './llm.mjs';
import * as T from './tools.mjs';
import { DOCS } from './docs.mjs';

const S = (type, extra = {}) => ({ type, ...extra });
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const str = S('string');
const strs = S('array', { items: str });

const nonEmpty = (v, name) => {
  if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  if (v.length > 20000) throw Object.assign(new Error(`${name} is too long`), { status: 400 });
  return v.trim();
};
const LINE_FORMAT =
  'Format: first one or two sentences giving an overview of what the code does. Then one entry per line of code, ' +
  'each on its own line, exactly as "Line N: explanation" (N = 1-based line number as numbered above). ' +
  'Use "Lines N-M: explanation" for a block. Skip blank lines. Keep each explanation to one sentence.';
const ANNOTATE_FORMAT =
  `Return every line of the code exactly as given (same order, same text, same count). ` +
  `Append to the end of a line " ${T.ANNOTATION} explanation" to explain it. Do not change any code.`;

// ======================================================================
// Process 1 (+ 4): general question  — model_2
// r1 -> [tool_1 compose] -> r1 + r2 -> [model_2 generate]~ -> r1 + r3 + r4 + r5* + r6* -> [tool_1 compose] -> r7 + r4 + r5* + r6*
// ======================================================================
export function composeGeneralPrompt(r1) {
  return `A student asks a general Python programming question.\n\nQuestion:\n"""${r1}"""\n\n` +
    'Return: "answer" — a clear explanation in plain prose (no code blocks, at most ~150 words); ' +
    '"example" — a short, self-contained Python example (≤ 15 lines, no markdown fences) that illustrates the answer; ' +
    '"keywords" — the names of the built-in or standard-library functions/methods used in the example (e.g. "len", "str.split", "range"); ' +
    '"suggestions" — 3 short follow-up questions the student might ask next.';
}
export async function p1({ question }) {
  const r1 = nonEmpty(question, 'question');
  const r2 = composeGeneralPrompt(r1);
  const out = await callModel({ role: 'model_2', prompt: r2, schema: obj({ answer: str, example: str, keywords: strs, suggestions: strs }) });
  const r4 = T.normalizeCode(stripFences(out.example));
  const r5 = out.keywords.slice(0, 12);
  const r6 = out.suggestions.filter(Boolean).slice(0, 5);
  const r7 = T.composeCard('general', { question: r1, answer: out.answer.trim(), example: r4 });
  // Process 4: (r5* + r13) -> [tool_3 match] -> r14*
  const r14 = T.matchDocs(r5, DOCS);
  return { r7, r4, r5, r6, r14 };
}

// Process 5 lookup: r15 + r14* -> [tool_1 select] -> r16
export function p5({ matched, keyword }) {
  return { r16: T.selectDoc(matched || T.matchDocs([keyword]), keyword) };
}

// ======================================================================
// Process 2 (and the translate+extract tail of 6 and 7): code -> [model_2 translate]~ -> text -> [tool_1 extract] -> overview + records*
// ======================================================================
export function composeTranslatePrompt(code, what = 'code') {
  return `Explain this ${what} line by line for a student.\n\n${T.numberLines(code)}\n\n${LINE_FORMAT}\n` +
    'Return it in the field "explanation_text".';
}
export async function translateCode(role, code, what) {
  const r8 = (await callModel({ role, prompt: composeTranslatePrompt(code, what), schema: obj({ explanation_text: str }) })).explanation_text;
  const { overview, lines } = T.extractLineExplanations(r8);
  const codeLines = code.split('\n');
  return { overview, lines: lines.filter((l) => l.line <= codeLines.length).map((l) => ({ ...l, code: codeLines[l.line - 1] })) };
}
export async function p2({ code }) {
  const r4 = T.normalizeCode(nonEmpty(code, 'code'));
  const { overview: r9, lines: r10 } = await translateCode('model_2', r4, 'Python code');
  return { r9, r10 };
}

// ======================================================================
// Process 6: question about code — model_2
// r17 -> [human specify] -> r17 + r18 -> [tool_1 compose] -> r19 -> [model_2 generate]~ -> r20 + r21 + r22*
//     -> [model_2 translate]~ -> r20 + r23 + r22* -> [tool_1 extract] -> r20 + r24 + r25* + r22*
// ======================================================================
export function composeCodeQuestion(r17, r18) {
  return { task: 'answer-question-about-code', code: r17, question: r18 }; // r19 (instruction record)
}
export async function p6({ code, question }) {
  const r19 = composeCodeQuestion(T.normalizeCode(nonEmpty(code, 'code')), nonEmpty(question, 'question'));
  const prompt = `A student has a question about their Python code.\n\nRequest (JSON):\n${JSON.stringify(r19, null, 2)}\n\n` +
    'Return: "answer" — a direct answer to the question in prose (no code blocks); ' +
    '"code" — a short Python snippet (≤ 15 lines, no fences) that illustrates the answer, related to the student\'s code; ' +
    '"suggestions" — 3 short follow-up questions.';
  const out = await callModel({ role: 'model_2', prompt, schema: obj({ answer: str, code: str, suggestions: strs }) });
  const r21 = T.normalizeCode(stripFences(out.code));
  const { overview: r24, lines: r25 } = await translateCode('model_2', r21, 'Python snippet');
  return { r20: out.answer.trim(), r24, r25, r22: out.suggestions.slice(0, 5) };
}

// ======================================================================
// Process 7: help write code (pseudocode) — model_2
// r26 -> [tool_1 compose] -> r27 -> [model_2 generate]~ -> r28 + r29* -> [model_2 translate]~ -> r30 + r29* -> [tool_1 extract] -> r31 + r32* + r29*
// ======================================================================
export function composeWritePrompt(r26) {
  return `A student wants to write a Python program and asks for help getting started.\n\nWhat they want to write:\n"""${r26}"""\n\n` +
    'Do NOT write the Python solution. Return: "pseudocode" — step-by-step pseudocode (indented, one step per line, ≤ 20 lines, no fences, not valid Python); ' +
    '"notes" — 2–4 short tips about pitfalls or concepts they will need.';
}
export async function p7({ request }) {
  const r27 = composeWritePrompt(nonEmpty(request, 'request'));
  const out = await callModel({ role: 'model_2', prompt: r27, schema: obj({ pseudocode: str, notes: strs }) });
  const r28 = T.normalizeCode(stripFences(out.pseudocode));
  const { overview: r31, lines: r32 } = await translateCode('model_2', r28, 'pseudocode');
  return { r31, r32, r29: out.notes };
}

// ======================================================================
// Process 8 (+ 18): explain code — expand into annotated code, extract per-line records
// r33 -> [tool_1 compose] -> r33 + r34 -> [model expand]~ -> r33 + r35 + r36 + r37* -> [tool_1 extract] -> r33 + r36 + r38* + r37*
// ======================================================================
export function composeExplainRequest(code, audience) {
  return { task: 'explain-code', audience, code }; // r34 / r74
}
async function explain(role, codeIn, withConcepts) {
  const r33 = T.normalizeCode(nonEmpty(codeIn, 'code'));
  const r34 = composeExplainRequest(r33, role === 'model_1' ? 'beginner, build understanding' : 'student');
  const prompt = `Explain this Python code.\n\nRequest (JSON):\n${JSON.stringify(r34, null, 2)}\n\n` +
    `"annotated_code": ${ANNOTATE_FORMAT} Annotate every non-trivial line.\n"summary": 2–3 sentences on what the code does overall.` +
    (withConcepts ? '\n"concepts": 2–5 programming concepts the code relies on (short phrases).' : '');
  const props = { annotated_code: str, summary: str };
  if (withConcepts) props.concepts = strs;
  const out = await callModel({ role, prompt, schema: obj(props) });
  const r38 = T.alignAnnotations(r33, stripFences(out.annotated_code));
  return { code: r33, summary: out.summary.trim(), lines: r38, concepts: out.concepts || [] };
}
export async function p8({ code }) {
  const { code: r33, summary: r36, lines: r38, concepts: r37 } = await explain('model_2', code, true);
  return { r33, r36, r38, r37 };
}

// ======================================================================
// Process 10: help fix code — model_2
// r41_1 -> [human specify] -> + r42 -> [tool_1 modify] -> r41_2 -> [tool_1 compose] -> r43 -> [model_2 modify]~ -> r44 + r45
//   -> [tool_2 match] -> r46* -> [tool_1 assign] -> r47_1 + r48* -> [model_2 expand]~ -> r47_2 -> [tool_1 extract] -> r49*
// ======================================================================
export async function p10({ code, issue }) {
  const r42 = nonEmpty(issue, 'issue');
  const r41_2 = T.normalizeCode(nonEmpty(code, 'code'));
  const r43 = { task: 'fix-code', code: r41_2, problem: r42 };
  const fix = await callModel({
    role: 'model_2',
    prompt: `A student's Python code does not work as intended.\n\nRequest (JSON):\n${JSON.stringify(r43, null, 2)}\n\n` +
      'Return "fixed_code": the student\'s code with the minimal changes needed to fix it (keep their style, names and unchanged lines exactly; no fences), and ' +
      '"explanation": 1–3 sentences on what was wrong.',
    schema: obj({ fixed_code: str, explanation: str }),
  });
  const r44 = T.normalizeCode(stripFences(fix.fixed_code));
  const r45 = fix.explanation.trim();
  const r46 = T.diffLines(r41_2, r44); // tool_2 match
  const { merged: r47_1, labels: r48 } = T.assignLabels(r46); // tool_1 assign
  let r49 = [];
  if (r48.some((l) => l !== 'unchanged')) {
    const exp = await callModel({
      role: 'model_2',
      prompt: `Below is a line diff of a student's code and its fix. Lines starting with "-" were removed, "+" were added, " " are unchanged.\n\n${r47_1}\n\n` +
        `Bug summary: ${r45}\n\n"annotated_diff": ${ANNOTATE_FORMAT} Annotate every "+" and "-" line with why it changed.`,
      schema: obj({ annotated_diff: str }),
    });
    r49 = T.alignAnnotations(r47_1, stripFences(exp.annotated_diff)); // extract from r47_2
  }
  return { r47: r47_1, r48, r45, r49, r44 };
}

// ======================================================================
// Processes 12, 13, 23: follow-up on a card (loop back to r7 / r64)
// r7 + r52 -> [tool_1 compose] -> r53 -> [model generate]~ -> r54 -> [tool_1 compose] -> r7 (thread appended)
// ======================================================================
export async function followup({ role, card, question }) {
  if (!card || typeof card !== 'object') throw Object.assign(new Error('card is required'), { status: 400 });
  const q = nonEmpty(question, 'question');
  const r53 = { conversation: T.cardToContext(card), followup: q };
  const out = await callModel({
    role: role === 'model_1' ? 'model_1' : 'model_2',
    prompt: `Continue helping the student. Earlier exchange:\n\n${r53.conversation}\n\nTheir follow-up question:\n"""${r53.followup}"""\n\n` +
      'Return "answer": a concise reply in prose (short inline code allowed, no long code blocks).',
    schema: obj({ answer: str }),
  });
  return { card: T.appendToThread(card, q, out.answer.trim()) };
}

// ======================================================================
// Process 15: tutor question — model_1
// r59 -> [tool_1 compose] -> r59 + r60 -> [model_1 generate]~ -> r59 + r61 -> [tool_1 extract] -> r59 + r62 + r63* -> [tool_1 compose] -> r64 + r62 + r63*
// ======================================================================
export function composeTutorPrompt(r59) {
  return `A student asks:\n"""${r59}"""\n\nWrite "answer_text": an explanation in 1–3 short paragraphs of plain prose that builds understanding ` +
    '(no code blocks; inline code in backticks is fine), followed by 2–5 key takeaways, each on its own line starting with "- ". ' +
    'If the question asks you to solve their assignment, explain the concepts instead of giving the solution.';
}
export async function p15({ question }) {
  const r59 = nonEmpty(question, 'question');
  const r60 = composeTutorPrompt(r59);
  const r61 = (await callModel({ role: 'model_1', prompt: r60, schema: obj({ answer_text: str }) })).answer_text;
  const { answer: r62, points: r63 } = T.extractKeyPoints(r61);
  const r64 = T.composeCard('tutor', { question: r59, answer: r62, points: r63 });
  return { r64, r62, r63 };
}

// Process 16: tutor question about code
export async function p16({ code, question }) {
  const r67 = { task: 'tutor-question-about-code', code: T.normalizeCode(nonEmpty(code, 'code')), question: nonEmpty(question, 'question') };
  const out = await callModel({
    role: 'model_1',
    prompt: `Request (JSON):\n${JSON.stringify(r67, null, 2)}\n\nReturn "answer": guide the student toward the answer in prose. ` +
      'Refer to their code by line or name; do not rewrite their code for them.',
    schema: obj({ answer: str }),
  });
  return { r68: out.answer.trim() };
}

// Process 17: break a task down — model_1 decompose
export async function p17({ task }) {
  const r70 = `A student needs to complete this programming task:\n"""${nonEmpty(task, 'task')}"""\n\n` +
    'Decompose it into an ordered list of small sub-tasks the student can do one at a time. Do not write code. ' +
    'Return "steps": 3–8 sub-tasks phrased as instructions to the student; "overview": 1–2 sentences on the overall approach.';
  const out = await callModel({ role: 'model_1', prompt: r70, schema: obj({ steps: strs, overview: str }) });
  return { r71: out.steps, r72: out.overview.trim() };
}

// Process 18: tutor explain code — model_1 expand
export async function p18({ code }) {
  const { code: r73, summary: r76, lines: r77 } = await explain('model_1', code, false);
  return { r73, r76, r77 };
}

// Process 19: hints for buggy code — model_1 modify, tool keeps only the hints
export async function p19({ code, issue }) {
  const r80 = { task: 'hint-for-bug', code: T.normalizeCode(nonEmpty(code, 'code')), problem: nonEmpty(issue, 'issue') };
  const out = await callModel({
    role: 'model_1',
    prompt: `Request (JSON):\n${JSON.stringify(r80, null, 2)}\n\nFirst fix the code privately in "fixed_code". Then write "hints": ` +
      '2–4 progressively more specific hints that lead the student to find the fix themselves. Hints must not contain the corrected code.',
    schema: obj({ fixed_code: str, hints: strs }),
  });
  // [tool_1 select]: r81 (fixed code) is dropped here and never leaves the server.
  const { hints } = T.selectHintsOnly(out);
  const leaked = hints.map((h) => redactCode(h, out.fixed_code, r80.code));
  return { r82: leaked };
}

// Processes 20–22: act on a selected span of a tutor answer
export const P20_CHOICES = { example: 'Show a small code example of this', usage: 'Show how this is used in a real program' };
export const P21_CHOICES = { simpler: 'Explain this more simply', deeper: 'Go deeper into this', analogy: 'Explain this with an everyday analogy' };

export async function p20({ selection, choice }) {
  const r83 = nonEmpty(selection, 'selection');
  if (!P20_CHOICES[choice]) throw Object.assign(new Error('invalid choice'), { status: 400 });
  const r85 = `${P20_CHOICES[choice]}:\n"""${r83}"""\n\nReturn "code": a short Python example (≤ 12 lines, no fences) and "explanation": 1–3 sentences about it.`;
  const out = await callModel({ role: 'model_1', prompt: r85, schema: obj({ code: str, explanation: str }) });
  return { r86: T.normalizeCode(stripFences(out.code)), r87: out.explanation.trim() };
}
export async function p21({ selection, choice }) {
  const r88 = nonEmpty(selection, 'selection');
  if (!P21_CHOICES[choice]) throw Object.assign(new Error('invalid choice'), { status: 400 });
  const r90 = `${P21_CHOICES[choice]}:\n"""${r88}"""\n\nReturn "text": your explanation in prose (≤ 120 words, no code blocks).`;
  const out = await callModel({ role: 'model_1', prompt: r90, schema: obj({ text: str }) });
  return { r91: out.text.trim() };
}
export async function p22({ selection, question }) {
  const r94 = { selection: nonEmpty(selection, 'selection'), question: nonEmpty(question, 'question') };
  const out = await callModel({
    role: 'model_1',
    prompt: `A student highlighted part of an explanation and asks about it.\n\nRequest (JSON):\n${JSON.stringify(r94, null, 2)}\n\nReturn "answer" in prose (≤ 150 words).`,
    schema: obj({ answer: str }),
  });
  return { r95: out.answer.trim() };
}

// ---------- helpers ----------
export function stripFences(s) {
  const m = String(s).match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  return m ? m[1] : String(s);
}
/** Enforce "hints only": drop any hint line that reproduces a changed line of the fixed code verbatim. */
export function redactCode(hint, fixed, original) {
  const orig = new Set(String(original).split('\n').map((l) => l.trim()));
  const changed = String(fixed).split('\n').map((l) => l.trim()).filter((l) => l.length > 8 && !orig.has(l));
  let h = hint;
  for (const c of changed) if (h.includes(c)) h = h.split(c).join('[…]');
  return h;
}
