// [tool compose] steps that build instructions (r3, r6*, r11*, …) and the [model …] calls that consume them.
// One prompt per model operation; each prompt is built only from the representations in the preceding state.
import { callModel } from "./model";
import type { Draft, DraftSpan, NodeRef, OutlineNode } from "../shared/types";
import { findNode, outlineToText, sectionIdOf } from "../shared/outline";

const GENERATOR = "You are a writing assistant that proposes ideas and prose for a writer. Be concrete, varied, and faithful to the writer's material. Never add commentary outside the requested JSON.";
const CRITIC = "You are a careful, constructive writing critic. You judge text; you do not rewrite it. Each critique names one specific problem and why it matters.";
const EDITOR = "You are a precise editor. You revise only the text you are given, keep the author's voice, and return only the revised text.";

const list = (key: string, min: number, max: number) => ({
  type: "object",
  properties: { [key]: { type: "array", items: { type: "string" }, minItems: min, maxItems: max } },
  required: [key],
});
const single = (key: string) => ({ type: "object", properties: { [key]: { type: "string" } }, required: [key] });

/** Validation of generative output: trimmed, non-empty, de-duplicated, bounded. */
export function cleanList(xs: unknown, max = 8): string[] {
  if (!Array.isArray(xs)) throw new Error("model returned no list");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of xs) {
    const s = String(x ?? "").trim().replace(/^[-*\d.)\s]+/, "");
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  if (!out.length) throw new Error("model returned an empty list");
  return out.slice(0, max);
}
function cleanText(x: unknown): string {
  const s = String(x ?? "").trim();
  if (!s) throw new Error("model returned empty text");
  return s;
}

async function pool<A, B>(xs: A[], n: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(xs.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (i < xs.length) {
        const k = i++;
        out[k] = await fn(xs[k]);
      }
    }),
  );
  return out;
}
const PAR = Number(process.env.MODEL_CONCURRENCY ?? 4);

// ---------- P1 ----------
/** r1 + r2 → r3 → [model generate]~ → r4* */
export async function generateMainIdeas(notes: string, topic: string): Promise<string[]> {
  const r3 = `Source notes:\n"""\n${notes}\n"""\n\nThe writer selected this as the focus of the piece:\n"""\n${topic}\n"""\n\nPropose 6-8 distinct main ideas (each one short sentence) that could become the sections of a piece about this focus, grounded in the notes.`;
  const r = await callModel<{ ideas: string[] }>({ system: GENERATOR, prompt: r3, schema: list("ideas", 3, 10) });
  return cleanList(r.ideas, 10);
}

/** r1 + r2 + r5* → r6* (one prompt per chosen idea) → [model generate]~ → r7* */
export async function generatePoints(notes: string, topic: string, ideas: string[]): Promise<{ idea: string; points: string[] }[]> {
  return pool(ideas, PAR, async (idea) => {
    const r6 = `Source notes:\n"""\n${notes}\n"""\n\nFocus of the piece: ${topic}\nAll chosen main ideas: ${ideas.map((i) => `\n- ${i}`).join("")}\n\nFor the main idea "${idea}", propose 4-6 supporting points (short phrases or one sentence each) that would be developed in that section. Avoid overlap with the other main ideas.`;
    const r = await callModel<{ points: string[] }>({ system: GENERATOR, prompt: r6, schema: list("points", 2, 8) });
    return { idea, points: cleanList(r.points, 8) };
  });
}

// ---------- P4 / P5 / P7 / P9 (section drafting) ----------
/** r9 → r11* or r14* or r27* or r40* (one prompt per section) → [model generate]~ → r12* or r15* or r28* or r41* */
export async function generateSections(outline: OutlineNode, sectionIds: string[], reason: string): Promise<{ nodeId: string; text: string }[]> {
  const whole = outlineToText(outline);
  return pool(sectionIds, PAR, async (id) => {
    const s = findNode(outline, id);
    if (!s) throw new Error(`unknown section ${id}`);
    const prompt = `Full outline of the piece:\n${whole}\n\n${reason}\nWrite the prose for the section "${s.text}". Cover these points in order:\n${outlineToText(s)}\n\nWrite 1-3 well-formed paragraphs (separate paragraphs with a blank line). No heading, no bullet points.`;
    const r = await callModel<{ text: string }>({ system: GENERATOR, prompt, schema: single("text") });
    return { nodeId: id, text: cleanText(r.text) };
  });
}

// ---------- P6 brainstorm ----------
/** r9 + r13 + r16 → r17 → [model generate]~ → r18* */
export async function brainstormAngles(outline: OutlineNode, draft: Draft, focus: string): Promise<string[]> {
  const r17 = `Outline:\n${outlineToText(outline)}\n\nDraft excerpt count: ${draft.length} sections.\n\nThe writer wants to brainstorm around:\n"""\n${focus}\n"""\n\nPropose 5-7 different angles or questions from which to think about this (each one short line).`;
  const r = await callModel<{ angles: string[] }>({ system: GENERATOR, prompt: r17, schema: list("angles", 3, 8) });
  return cleanList(r.angles);
}
/** r16 + r19* → r20* → [model generate]~ → r21* */
export async function brainstormIdeas(outline: OutlineNode, focus: string, angles: string[]): Promise<{ angle: string; ideas: string[] }[]> {
  return pool(angles, PAR, async (angle) => {
    const r20 = `Outline:\n${outlineToText(outline)}\n\nBrainstorm focus: "${focus}"\nAngle: "${angle}"\n\nGive 3-5 concrete ideas, examples or claims along this angle (one sentence each).`;
    const r = await callModel<{ ideas: string[] }>({ system: GENERATOR, prompt: r20, schema: list("ideas", 2, 6) });
    return { angle, ideas: cleanList(r.ideas, 6) };
  });
}

// ---------- P7 expand / P9 siblings ----------
/** r9 + r23 → r24 → [model generate]~ → r25* */
export async function generateChildren(outline: OutlineNode, nodeId: string): Promise<string[]> {
  const n = findNode(outline, nodeId);
  const r24 = `Outline:\n${outlineToText(outline)}\n\nPropose 4-6 new sub-points that would deepen the item "${n?.text}". They must not repeat its existing sub-points. One short sentence each.`;
  const r = await callModel<{ children: string[] }>({ system: GENERATOR, prompt: r24, schema: list("children", 2, 8) });
  return cleanList(r.children);
}
/** r9 + r36 → r37 → [model generate]~ → r38* */
export async function generateSiblings(outline: OutlineNode, nodeId: string): Promise<string[]> {
  const n = findNode(outline, nodeId);
  const r37 = `Outline:\n${outlineToText(outline)}\n\nPropose 3-5 new items at the same level as "${n?.text}" that would fit next to it and that the outline is missing. One short sentence each.`;
  const r = await callModel<{ siblings: string[] }>({ system: GENERATOR, prompt: r37, schema: list("siblings", 2, 6) });
  return cleanList(r.siblings);
}

// ---------- P8 critique & revise ----------
/** r13 + r29 → r30 → [model evaluate]~ → r31* */
export async function critique(draft: Draft, span: DraftSpan): Promise<string[]> {
  const ctx = draft.find((s) => s.nodeId === span.nodeId);
  const r30 = `Section "${ctx?.heading}":\n"""\n${ctx?.text}\n"""\n\nCritique this passage from it:\n"""\n${span.text}\n"""\n\nGive 3-6 distinct critiques (clarity, argument, evidence, flow, tone, concision...). One or two sentences each.`;
  const r = await callModel<{ critiques: string[] }>({ system: CRITIC, prompt: r30, schema: list("critiques", 1, 8) });
  return cleanList(r.critiques);
}
/** r13 + r29 + r32* → r33 → [model modify]~ → r34* */
export async function reviseForCritiques(draft: Draft, span: DraftSpan, critiques: string[]): Promise<string[]> {
  const ctx = draft.find((s) => s.nodeId === span.nodeId);
  const r33 = `Section context:\n"""\n${ctx?.text}\n"""\n\nPassage to revise:\n"""\n${span.text}\n"""\n\nAddress these critiques:${critiques.map((c) => `\n- ${c}`).join("")}\n\nReturn 3 alternative revisions of the passage only (each a drop-in replacement, similar length). The passage may begin or end mid-sentence: it will be pasted back between the text that precedes and follows it, so do not repeat or complete words that lie outside it.`;
  const r = await callModel<{ revisions: string[] }>({ system: EDITOR, prompt: r33, schema: list("revisions", 1, 4) });
  return cleanList(r.revisions, 4);
}

// ---------- P10 consistency ----------
/** r9 + r44 (+ edited r42) → r45 → [model generate]~ → r46* */
export async function reviseNode(outline: OutlineNode, edited: { before: string; after: string }, target: NodeRef): Promise<string[]> {
  const r45 = `Outline:\n${outlineToText(outline)}\n\nThe writer changed an outline item from "${edited.before}" to "${edited.after}".\nThe related item "${target.text}" (its ${target.relation}) may now be inconsistent. Propose 3 revised versions of that related item that fit the change. One short sentence each.`;
  const r = await callModel<{ revisions: string[] }>({ system: GENERATOR, prompt: r45, schema: list("revisions", 1, 4) });
  return cleanList(r.revisions, 4);
}
/** r9_9 + r44 → r48 → [model generate]~ → r49 */
export async function changeNote(edited: { before: string; after: string }, target: { before: string; after: string }): Promise<string> {
  const r48 = `An outline item was changed from "${edited.before}" to "${edited.after}". As a consequence, a related item was changed from "${target.before}" to "${target.after}". Write a one-sentence note (max 20 words) explaining why the related item was changed.`;
  const r = await callModel<{ note: string }>({ system: GENERATOR, prompt: r48, schema: single("note") });
  return cleanText(r.note);
}

// ---------- P12 alternatives ----------
/** r9 + r13 + r51 → r52 → [model generate]~ → r53* */
export async function alternativeSections(outline: OutlineNode, draft: Draft, nodeId: string): Promise<string[]> {
  const sid = sectionIdOf(outline, nodeId) ?? nodeId;
  const s = findNode(outline, sid);
  const cur = draft.find((d) => d.nodeId === sid);
  const r52 = `Outline:\n${outlineToText(outline)}\n\nCurrent text of section "${s?.text}":\n"""\n${cur?.text ?? "(none)"}\n"""\n\nWrite 3 alternative versions of this section that cover the same points with clearly different structure or emphasis. Each 1-3 paragraphs, paragraphs separated by blank lines.`;
  const r = await callModel<{ alternatives: string[] }>({ system: GENERATOR, prompt: r52, schema: list("alternatives", 2, 4) });
  return cleanList(r.alternatives, 4);
}

// ---------- P13 rewrite ----------
/** r13 + r55 + r56 + r57 → r58 → [model modify]~ → r56 (next version) */
export async function rewriteExcerpt(draft: Draft, span: DraftSpan, excerpt: string, instruction: string): Promise<string> {
  const ctx = draft.find((s) => s.nodeId === span.nodeId);
  const r58 = `Surrounding section:\n"""\n${ctx?.text}\n"""\n\nExcerpt:\n"""\n${excerpt}\n"""\n\nInstruction from the writer: ${instruction}\n\nRewrite the excerpt following the instruction. Return only the rewritten excerpt. The passage may begin or end mid-sentence: it will be pasted back between the text that precedes and follows it, so do not repeat or complete words that lie outside it.`;
  const r = await callModel<{ text: string }>({ system: EDITOR, prompt: r58, schema: single("text") });
  return cleanText(r.text);
}
