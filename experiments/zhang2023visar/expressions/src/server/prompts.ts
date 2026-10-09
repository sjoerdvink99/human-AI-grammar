// [tool compose] steps that build *_prompt_1 instruction representations.
// Each prompt is built only from the representations present in the state before the model step.
import { flatten, findNode, pathTo, outlineToText, type Outline, type OutlineNode } from "../shared/outline.ts";

export const SYSTEM = {
  ideation:
    "You are a writing coach helping a writer plan an argumentative essay. You suggest; the writer decides. Be concrete and concise. Never write the essay for them in this step. Reply only through the JSON schema.",
  drafter:
    "You are a careful essay drafter. You write one block of an argumentative essay at a time, in plain prose (no headings, no lists, no markdown), consistent with the writer's outline and the surrounding draft. Reply only through the JSON schema.",
  critic:
    "You are a rigorous critic of argumentation. You identify logical fallacies precisely and only when they are actually present; you quote the text exactly. Reply only through the JSON schema.",
  editor:
    "You are an editor who rewrites passages of an argumentative essay. Keep the writer's meaning and voice unless asked otherwise. Return only the rewritten passage text, with no commentary. Reply only through the JSON schema.",
};

const clip = (s: string, n = 6000) => (s.length > n ? s.slice(0, n) + "\n[…]" : s);

/** P1 aspect_prompt_1 = text_1 + argument_1 */
export function aspectPrompt(text: string, argument: string): string {
  return `The writer's text:
"""
${clip(text)}
"""

The writer selected this as the argument they want to make:
"""
${argument}
"""

List 6 distinct aspects (angles, dimensions or lines of reasoning) from which this argument could be discussed in an essay, e.g. economic, ethical, historical, practical. Each aspect is a short noun phrase (2–6 words). Return them as "items".`;
}

/** P1 discussion_prompts_1* / P6 elaboration_discussion_prompts_1*: one prompt per selected aspect */
export function discussionPrompt(argument: string, aspect: string, context: { text?: string; draft?: string }): string {
  const ctx = context.draft
    ? `The current essay draft:\n"""\n${clip(context.draft)}\n"""\n\nThe writer wants to elaborate on this passage of it:\n"""\n${argument}\n"""`
    : `The writer's text:\n"""\n${clip(context.text ?? "")}\n"""\n\nThe argument:\n"""\n${argument}\n"""`;
  return `${ctx}

Aspect to discuss: "${aspect}"

Propose 4 concrete discussion points that develop the ${context.draft ? "passage" : "argument"} from this aspect. Each point is one sentence stating a claim or idea the essay could make. Return them as "points".`;
}

/** P6 elaboration_prompt_1 = draft_1 + goal_focus_1 */
export function elaborationPrompt(draft: string, focus: string): string {
  return `The current essay draft:
"""
${clip(draft)}
"""

The writer selected this passage to elaborate on:
"""
${focus}
"""

List 5 distinct aspects from which this passage could be elaborated (short noun phrases, 2–6 words), different from what the draft already covers. Return them as "items".`;
}

/** P7 counterargument_prompt_1 */
export function counterargumentPrompt(draft: string, focus: string): string {
  return `The current essay draft:
"""
${clip(draft)}
"""

Selected passage:
"""
${focus}
"""

List 4 strong counterarguments a thoughtful opponent could raise against the selected passage. Each is one or two sentences, stated fairly and specifically. Return them as "items".`;
}

/** P9 evidence_prompt_1 */
export function evidencePrompt(draft: string, focus: string): string {
  return `The current essay draft:
"""
${clip(draft)}
"""

Selected passage:
"""
${focus}
"""

Suggest 4 pieces of evidence that could support the selected passage: kinds of data, studies, historical examples, expert positions or concrete cases. Each is one or two sentences. Do not invent precise statistics or citations; describe the evidence and where the writer could find it. Return them as "items".`;
}

/** P8 fallacy_prompt_1 */
export function fallacyPrompt(draft: string, focus: string): string {
  return `The current essay draft (context):
"""
${clip(draft)}
"""

Check this selected passage for logical fallacies:
"""
${focus}
"""

For each fallacy that is actually present in the selected passage give its name, the exact quote from the selected passage where it occurs (copied verbatim), and a one-or-two sentence explanation. If there are none, return an empty list. Return them as "fallacies".`;
}

/** P8 fallacy_revision_prompt_1 */
export function fallacyRevisionPrompt(draft: string, focus: string, fallacies: { name: string; quote: string; explanation: string }[]): string {
  return `Essay draft (context):
"""
${clip(draft)}
"""

Passage to revise:
"""
${focus}
"""

Fallacies to fix:
${fallacies.map((f) => `- ${f.name}: "${f.quote}" — ${f.explanation}`).join("\n")}

Write 3 different revised versions of the passage that remove these fallacies while keeping its point and length roughly similar. Each item is the full replacement passage. Return them as "items".`;
}

/** P12 alternative_prompt_1 */
export function alternativePrompt(draft: string, focus: string): string {
  return `Essay draft (context):
"""
${clip(draft)}
"""

Selected passage:
"""
${focus}
"""

Write 3 alternative versions of the selected passage that say the same thing differently (vary wording, structure, emphasis). Each must fit in place of the selection. Return them as "items".`;
}

/** P13 refinement_prompt_1 = refinement_block_1 + refinement_focus_1 + refinement_instruction_1 */
export function refinementPrompt(draft: string, block: string, focus: string, instruction: string): string {
  return `Essay draft (context):
"""
${clip(draft)}
"""

Paragraph to refine:
"""
${block}
"""

The writer selected this part of it:
"""
${focus}
"""

The writer's instruction: ${instruction}

Rewrite the whole paragraph following the instruction, concentrating changes on the selected part. Return it as "paragraph".`;
}

/** P10 dependency_prompt_1 */
export function dependencyPrompt(outline: Outline, parentId: string, previousParentText: string, nodeId: string): string {
  const parent = findNode(outline, parentId);
  const dep = findNode(outline, nodeId);
  return `Essay outline:
${outlineToText(outline)}

The writer changed an outline item
from: "${previousParentText}"
to:   "${parent?.text ?? ""}"

This item depends on it and may no longer fit:
"${dep?.text ?? ""}" (${dep?.kind})

Propose 3 replacement texts for the dependent item that fit the changed item and the rest of the outline. Each is one sentence (or a short noun phrase if the original was a short phrase). Return them as "items".`;
}

/** P4/P5/P7/P9/P10 draft prompts: one per outline node */
export function draftBlockPrompt(outline: Outline, n: OutlineNode, draft?: string): string {
  const path = pathTo(outline, n.id);
  const parent = path.length > 1 ? path[path.length - 2] : null;
  const role: Record<string, string> = {
    thesis:
      "Write the introduction paragraph: present the issue, state the thesis clearly, and preview the aspects in the outline.",
    point: "Write one body paragraph developing this point, with reasoning and an illustrative example.",
    goal: "Write one paragraph that addresses this goal the writer set for the essay.",
    counterargument: `Write one paragraph that fairly presents this counterargument to "${parent?.text}" and then rebuts or qualifies it.`,
    evidence: `Write one paragraph that brings in this evidence in support of "${parent?.text}". Do not fabricate exact numbers or citations.`,
  };
  const draftCtx = draft ? `\nCurrent draft (for continuity; do not repeat it):\n"""\n${clip(draft, 5000)}\n"""\n` : "";
  return `Essay outline:
${outlineToText(outline)}
${draftCtx}
Write the block for this outline item:
"${n.text}" (${n.kind})${parent ? `\nIt sits under: "${parent.text}" (${parent.kind})` : ""}

${role[n.kind] ?? role.point}
Length: 70–150 words. Plain prose only. Return it as "paragraph".`;
}

export function modelNodes(outline: Outline, ids: string[]): OutlineNode[] {
  const set = new Set(ids);
  return flatten(outline)
    .map((f) => f.node)
    .filter((n) => set.has(n.id) && n.kind !== "aspect");
}
