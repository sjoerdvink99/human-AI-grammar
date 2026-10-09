// One function per model operation in the design. Each prompt is built only from the
// representations present in the state that precedes the operation.
import { z } from "zod";
import { callModel } from "./model.ts";
import { briefToText, docToText } from "../shared/tools.ts";
import {
  AssignmentSchema,
  BriefSuggestionSchema,
  LabelEvaluationSchema,
  RevisionSchema,
  ScoresSchema,
  type Assignment,
  type Brief,
  type BriefSuggestion,
  type Doc,
  type Label,
  type LabelEvaluation,
  type Revision,
  type Scores,
  type Selection,
} from "../shared/types.ts";

const textList = (min: number, max: number) => z.array(z.string().min(1)).min(min).max(max + 2).transform((a) => a.slice(0, max));

function selectionText(doc: Doc, sel: Selection): string {
  const p = doc.paragraphs.find((x) => x.id === sel.paragraphId);
  if (!p) throw new Error(`unknown paragraph ${sel.paragraphId}`);
  return `Selected passage (from paragraph [${p.id}]):\n"""${sel.text}"""\n\nFull paragraph [${p.id}]:\n"""${p.text}"""`;
}

/** Keep only revisions/evaluations that refer to paragraphs that exist. */
function onlyKnownParagraphs<T extends { paragraphId: string }>(doc: Doc, items: T[], allowed?: Set<string>): T[] {
  const ids = new Set(doc.paragraphs.map((p) => p.id));
  const kept = items.filter((i) => ids.has(i.paragraphId) && (!allowed || allowed.has(i.paragraphId)));
  if (kept.length === 0) throw new Error("model output referred to no existing paragraph");
  return kept;
}

/** P1 [model_2 generate]~ : r1 brief → r2 suggestions*. */
export async function suggestBrief(brief: Brief): Promise<BriefSuggestion[]> {
  const prompt = `Here is a writing brief, possibly incomplete:\n\n${briefToText(brief)}\n\n` +
    `Suggest 4 to 6 concrete improvements or completions for the brief. Each suggestion targets one field ` +
    `(one of: topic, genre, audience, tone, length, keyPoints) and its text is the proposed new value or an addition to that field, ` +
    `written so it could be pasted directly into the field. Prefer filling empty fields first.\n\n` +
    `Return JSON: [{"field": "audience", "text": "..."}, ...]`;
  return callModel("model_2", prompt, z.array(BriefSuggestionSchema).min(1).max(8));
}

/** P2 [model_1 generate]~ : r4 composed prompt → r5 document. */
export async function generateDraft(composedPrompt: string): Promise<Doc> {
  const prompt = `${composedPrompt}\n\nReturn JSON: {"title": "...", "paragraphs": ["first paragraph", "second paragraph", ...]}. ` +
    `Use 3 to 10 paragraphs of plain prose (no markdown, no headings inside paragraphs).`;
  const out = await callModel(
    "model_1",
    prompt,
    z.object({ title: z.string(), paragraphs: z.array(z.string().min(1)).min(1) }),
  );
  return { title: out.title, paragraphs: out.paragraphs.map((text, i) => ({ id: `p${i + 1}`, text })) };
}

/** P4/P5 [model_2 generate]~ : r5 + r1 + r6/r9 (+ r10) → r7/r11 alternatives*. */
export async function rewriteAlternatives(doc: Doc, brief: Brief, sel: Selection, instruction?: string): Promise<string[]> {
  const prompt = `Writing brief:\n${briefToText(brief)}\n\nDocument:\n${docToText(doc)}\n\n${selectionText(doc, sel)}\n\n` +
    (instruction?.trim()
      ? `Rewrite ONLY the selected passage following this instruction from the writer: "${instruction.trim()}".`
      : `Rewrite ONLY the selected passage in different ways that fit the brief and the surrounding text better (vary wording, rhythm, specificity).`) +
    ` Each alternative must be a drop-in replacement for the selected passage alone. Give 4 alternatives.\n\nReturn JSON: ["alternative 1", "alternative 2", ...]`;
  return callModel("model_2", prompt, textList(1, 4));
}

/** P6 [model_2 evaluate]~ : r5 + r13 → r14 scores + r15 critiques*. */
export async function critique(doc: Doc, sel: Selection): Promise<{ scores: Scores; critiques: string[] }> {
  const prompt = `Document:\n${docToText(doc)}\n\n${selectionText(doc, sel)}\n\n` +
    `Evaluate the selected passage in the context of the document. Score it 1-5 (5 best) on clarity, coherence, concision and engagement, ` +
    `and list 3 to 6 specific critique remarks about weaknesses.\n\n` +
    `Return JSON: {"scores": {"clarity": n, "coherence": n, "concision": n, "engagement": n}, "critiques": ["...", ...]}`;
  return callModel("model_2", prompt, z.object({ scores: ScoresSchema, critiques: textList(1, 8) }));
}

/** P6 [model_2 modify]~ : r5 + r13 + r14 + r15 → r16 refined critiques*. */
export async function refineCritiques(doc: Doc, sel: Selection, scores: Scores, critiques: string[]): Promise<string[]> {
  const prompt = `Document:\n${docToText(doc)}\n\n${selectionText(doc, sel)}\n\n` +
    `Scores (1-5): ${JSON.stringify(scores)}\n\nCritique remarks:\n${critiques.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n\n` +
    `Rewrite these critique remarks into a shorter list of actionable editing advice: merge duplicates, drop vague remarks, ` +
    `prioritise by the lowest scores, and phrase each item as a concrete instruction ("Replace…", "Cut…", "Add…").\n\n` +
    `Return JSON: ["advice 1", "advice 2", ...]`;
  return callModel("model_2", prompt, textList(1, 6));
}

/** P7 [model_1 generate]~ : r5 + r13 + r14 + r16 → r17 revisions*. */
export async function reviseFromCritique(doc: Doc, sel: Selection, scores: Scores, advice: string[]): Promise<Revision[]> {
  const prompt = `Document:\n${docToText(doc)}\n\n${selectionText(doc, sel)}\n\nScores (1-5): ${JSON.stringify(scores)}\n\n` +
    `Editing advice:\n${advice.map((c, i) => `${i + 1}. ${c}`).join("\n")}\n\n` +
    `Write 3 alternative revisions of paragraph [${sel.paragraphId}] that apply the advice to the selected passage. Each revision is the ` +
    `complete new text of that paragraph. Explain in one sentence which advice each addresses.\n\n` +
    `Return JSON: [{"paragraphId": "${sel.paragraphId}", "text": "full revised paragraph", "rationale": "..."}, ...]`;
  const out = await callModel("model_1", prompt, z.array(RevisionSchema).min(1));
  return onlyKnownParagraphs(doc, out, new Set([sel.paragraphId]));
}

/** P8 [model_1 generate]~ : r1 + r5 → r19 labels*. */
export async function generateLabels(brief: Brief, doc: Doc): Promise<string[]> {
  const prompt = `Writing brief:\n${briefToText(brief)}\n\nDocument:\n${docToText(doc)}\n\n` +
    `Identify 3 to 7 themes or aspects that this document addresses or should address given the brief. ` +
    `Each label is a short noun phrase (1-4 words).\n\nReturn JSON: ["label", ...]`;
  const labels = await callModel("model_1", prompt, textList(1, 7));
  return [...new Set(labels.map((l) => l.trim()).filter(Boolean))];
}

/** P8 [model_1 assign] : r1 + r5 + r19 → r20 assignments*. Output restricted to the given labels/paragraphs. */
export async function assignLabels(doc: Doc, labels: Label[]): Promise<Assignment[]> {
  const prompt = `Document:\n${docToText(doc)}\n\nLabels (id: name):\n${labels.map((l) => `${l.id}: ${l.name}`).join("\n")}\n\n` +
    `For every paragraph, decide which labels it addresses and how strongly (strength 0.0-1.0; omit pairs below 0.2). ` +
    `Use only the paragraph ids and label ids shown.\n\n` +
    `Return JSON: [{"paragraphId": "p1", "labelId": "${labels[0]?.id ?? "l1"}", "strength": 0.8}, ...]`;
  const out = await callModel("model_1", prompt, z.array(AssignmentSchema));
  const labelIds = new Set(labels.map((l) => l.id));
  const paraIds = new Set(doc.paragraphs.map((p) => p.id));
  const seen = new Set<string>();
  return out.filter((a) => {
    const key = `${a.paragraphId}|${a.labelId}`;
    if (!labelIds.has(a.labelId) || !paraIds.has(a.paragraphId) || seen.has(key) || a.strength < 0.2) return false;
    seen.add(key);
    return true;
  });
}

function labelContext(doc: Doc, label: string, assignments: Assignment[]): string {
  const lines = doc.paragraphs.map((p) => {
    const a = assignments.find((x) => x.paragraphId === p.id);
    return `[${p.id}] ${a ? `strength ${a.strength.toFixed(2)}` : "not addressed"}`;
  });
  return `Selected theme: "${label}"\nHow strongly each paragraph currently addresses it:\n${lines.join("\n")}`;
}

/** P10 [model_1 generate]~ : r1 + r5 + r20 + r22 → r23 revisions*. */
export async function reviseForLabel(brief: Brief, doc: Doc, label: string, assignments: Assignment[]): Promise<Revision[]> {
  const prompt = `Writing brief:\n${briefToText(brief)}\n\nDocument:\n${docToText(doc)}\n\n${labelContext(doc, label, assignments)}\n\n` +
    `Propose 3 paragraph revisions that would make the document address the theme "${label}" better, choosing the paragraphs where ` +
    `that helps most. Each revision is the complete new text of one existing paragraph.\n\n` +
    `Return JSON: [{"paragraphId": "p2", "text": "full revised paragraph", "rationale": "one sentence"}, ...]`;
  return onlyKnownParagraphs(doc, await callModel("model_1", prompt, z.array(RevisionSchema).min(1)));
}

/** P11 [model_1 evaluate]~ : r1 + r5 + r20 + r25 → r26 evaluations*. */
export async function evaluateForLabel(brief: Brief, doc: Doc, label: string, assignments: Assignment[]): Promise<LabelEvaluation[]> {
  const prompt = `Writing brief:\n${briefToText(brief)}\n\nDocument:\n${docToText(doc)}\n\n${labelContext(doc, label, assignments)}\n\n` +
    `Evaluate, paragraph by paragraph, how well the document handles the theme "${label}" given the brief. ` +
    `For each paragraph give a score 1-5, a one-sentence comment, and a short concrete suggestion for the writer.\n\n` +
    `Return JSON: [{"paragraphId": "p1", "score": 3, "comment": "...", "suggestion": "..."}, ...]`;
  return onlyKnownParagraphs(doc, await callModel("model_1", prompt, z.array(LabelEvaluationSchema).min(1)));
}
