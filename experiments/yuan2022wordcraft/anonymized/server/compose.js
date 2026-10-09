// [tool compose] steps: deterministic prompt construction.
// Each function builds a prompt only from the representations in the preceding state.

const CONTEXT_CHARS = 4000;

/** Split r4 around a selection {start, end}. */
export function splitAt(r4, sel) {
  const start = Math.max(0, Math.min(sel?.start ?? r4.length, r4.length));
  const end = Math.max(start, Math.min(sel?.end ?? start, r4.length));
  return {
    before: r4.slice(Math.max(0, start - CONTEXT_CHARS), start),
    selected: r4.slice(start, end),
    after: r4.slice(end, end + CONTEXT_CHARS),
  };
}

function listSpec(n, what) {
  return `Return ONLY a JSON array of exactly ${n} strings, each one ${what}. No commentary, no markdown fences.`;
}

function doc(r4) {
  return `<document>\n${r4}\n</document>`;
}

function marked({ before, selected, after }) {
  return `<document>\n${before}<selection>${selected}</selection>${after}\n</document>`;
}

// P1: r1 -> r2
export function composeR2(r1) {
  return [
    'You are a writing assistant. Write a first draft based on the brief below.',
    `<brief>\n${r1}\n</brief>`,
    'Return only the draft text, no title line unless the brief asks for one, no commentary.',
  ].join('\n\n');
}

// P2: r4 + r5 -> r6 (continue at the selection)
export function composeR6(r4, r5, n = 3) {
  const parts = splitAt(r4, r5);
  const anchor = parts.selected ? 'right after the selected text' : 'at the <selection></selection> marker';
  return [
    'You are a writing assistant helping someone write the document below.',
    marked(parts),
    `Write ${n} different possible continuations of the text ${anchor}. Each should be 1-3 sentences that flow naturally from the preceding text and match its voice. Do not repeat the existing text.`,
    listSpec(n, 'a continuation'),
  ].join('\n\n');
}

// P3: r4 + r8 -> r9 (rewrite the selection)
export function composeR9(r4, r8, n = 3) {
  const parts = splitAt(r4, r8);
  return [
    'You are a writing assistant helping someone revise the document below.',
    marked(parts),
    `Rewrite ONLY the text inside <selection> in ${n} different ways. Keep its meaning and keep it fitting seamlessly into the surrounding text; vary wording, rhythm and emphasis.`,
    listSpec(n, 'a full replacement for the selected text'),
  ].join('\n\n');
}

// P5: r4 + r12 -> r13 (elaborate the selection)
export function composeR13(r4, r12, n = 3) {
  const parts = splitAt(r4, r12);
  return [
    'You are a writing assistant helping someone develop the document below.',
    marked(parts),
    `Expand the text inside <selection> in ${n} different ways: add detail, examples, description or explanation so it becomes richer and longer, while staying consistent with the rest of the document.`,
    listSpec(n, 'an expanded version of the selected text'),
  ].join('\n\n');
}

// P6: r4 + r15 + r16 -> r17 (rewrite the selection following an instruction)
export function composeR17(r4, r15, r16, n = 3) {
  const parts = splitAt(r4, r15);
  return [
    'You are a writing assistant helping someone revise the document below.',
    marked(parts),
    `<instruction>\n${r16}\n</instruction>`,
    `Rewrite ONLY the text inside <selection> following the instruction. Give ${n} different versions that each fit into the surrounding text.`,
    listSpec(n, 'a full replacement for the selected text'),
  ].join('\n\n');
}

// P7: r4 + r19 -> r20 (freeform request about the whole document)
export function composeR20(r4, r19) {
  return [
    'You are a writing assistant working on the document below.',
    doc(r4),
    `<request>\n${r19}\n</request>`,
    'Respond to the request. If it asks for new text, return only that text; otherwise answer concisely.',
  ].join('\n\n');
}

// P8: r4 -> r22 (ask for next-step instructions)
export function composeR22(r4, n = 4) {
  return [
    'You are a writing assistant looking at the document below.',
    doc(r4),
    `Suggest ${n} distinct, concrete things the writer could ask you to write next for this document (e.g. a next scene, a counter-argument, a conclusion, a description of a character). Phrase each as a short imperative instruction (max 15 words).`,
    listSpec(n, 'an instruction'),
  ].join('\n\n');
}

// P8: r4 + r24 -> r25
export function composeR25(r4, r24) {
  return [
    'You are a writing assistant working on the document below.',
    doc(r4),
    `<instruction>\n${r24}\n</instruction>`,
    'Write the text the instruction asks for so it can be added to the document, matching its voice. Return only the new text.',
  ].join('\n\n');
}
