// [model op] steps: one function per model operation, with typed inputs and validated outputs.
import { callModel } from './llm.js';
import * as C from './compose.js';

export const N_CANDIDATES = 3;
export const N_SUGGESTIONS = 4;

/** Parse a model reply as a JSON array of n non-empty strings. Throws if invalid. */
export function parseStringList(text, n) {
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const a = t.indexOf('[');
  const b = t.lastIndexOf(']');
  if (a < 0 || b < a) throw new Error('No JSON array in model output');
  const arr = JSON.parse(t.slice(a, b + 1));
  if (!Array.isArray(arr)) throw new Error('Not an array');
  const items = arr.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean);
  if (items.length === 0) throw new Error('Empty list');
  return items.slice(0, n);
}

export function cleanText(text) {
  const t = String(text).trim();
  if (!t) throw new Error('Empty model output');
  return t;
}

async function list(prompt, n) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return parseStringList(await callModel(prompt), n);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

function requireText(v, name) {
  if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error(`${name} is required`), { status: 400 });
  return v;
}

function requireSpan(r4, sel, name, allowEmpty = false) {
  if (!sel || !Number.isInteger(sel.start) || !Number.isInteger(sel.end) || sel.start < 0 || sel.end < sel.start || sel.end > r4.length)
    throw Object.assign(new Error(`${name} must be a valid range in the document`), { status: 400 });
  if (!allowEmpty && sel.end === sel.start) throw Object.assign(new Error('Select some text first'), { status: 400 });
  return sel;
}

// P1: [tool compose] r1 -> r2, [model generate]~ r2 -> r3
export async function generateDraft({ r1 }) {
  const r2 = C.composeR2(requireText(r1, 'r1'));
  return { r2, r3: cleanText(await callModel(r2)) };
}

// P2: [tool compose] r4+r5 -> r6, [model generate]~ r6 -> r7*
export async function generateContinuations({ r4, r5 }) {
  requireText(r4, 'r4');
  const r6 = C.composeR6(r4, requireSpan(r4, r5, 'r5', true), N_CANDIDATES);
  return { r6, r7: await list(r6, N_CANDIDATES) };
}

// P3: [tool compose] r4+r8 -> r9, [model modify]~ r9 -> r10*
export async function rewriteSelection({ r4, r8 }) {
  requireText(r4, 'r4');
  const r9 = C.composeR9(r4, requireSpan(r4, r8, 'r8'), N_CANDIDATES);
  return { r9, r10: await list(r9, N_CANDIDATES) };
}

// P5: [tool compose] r4+r12 -> r13, [model expand]~ r13 -> r14*
export async function expandSelection({ r4, r12 }) {
  requireText(r4, 'r4');
  const r13 = C.composeR13(r4, requireSpan(r4, r12, 'r12'), N_CANDIDATES);
  return { r13, r14: await list(r13, N_CANDIDATES) };
}

// P6: [tool compose] r4+r15+r16 -> r17, [model modify]~ r17 -> r18*
export async function customRewrite({ r4, r15, r16 }) {
  requireText(r4, 'r4');
  const r17 = C.composeR17(r4, requireSpan(r4, r15, 'r15'), requireText(r16, 'r16'), N_CANDIDATES);
  return { r17, r18: await list(r17, N_CANDIDATES) };
}

// P7: [tool compose] r4+r19 -> r20, [model generate]~ r20 -> r21
export async function freeform({ r4, r19 }) {
  const r20 = C.composeR20(requireText(r4, 'r4'), requireText(r19, 'r19'));
  return { r20, r21: cleanText(await callModel(r20)) };
}

// P8a: [tool compose] r4 -> r22, [model generate]~ r22 -> r23*
export async function suggestInstructions({ r4 }) {
  const r22 = C.composeR22(requireText(r4, 'r4'), N_SUGGESTIONS);
  return { r22, r23: await list(r22, N_SUGGESTIONS) };
}

// P8b: [tool compose] r4+r24 -> r25, [model generate]~ r25 -> r26
export async function followSuggestion({ r4, r24 }) {
  const r25 = C.composeR25(requireText(r4, 'r4'), requireText(r24, 'r24'));
  return { r25, r26: cleanText(await callModel(r25)) };
}
