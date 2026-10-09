// [tool compose] prompt construction. One builder per model operation in design.json.
// Each builder takes only the representations present in the state before the model step.
import type { DraftRequestItem, EvidenceType, Fallacy } from "../src/shared/types";

const KIND_LABEL: Record<string, string> = {
  claim: "main claim",
  aspect: "high-level aspect",
  point: "discussion point",
  counterargument: "counterargument",
  evidence: "supporting evidence",
  goal: "writer-defined goal",
};

function chain(ancestors: { text: string; kind: string }[]): string {
  if (!ancestors.length) return "(none — this is a top-level goal)";
  return ancestors.map((a, i) => `${"  ".repeat(i)}- ${KIND_LABEL[a.kind] ?? a.kind}: ${a.text}`).join("\n");
}

const LIMIT = (s: string, n = 6000) => (s.length > n ? s.slice(0, n) + " …" : s);

/** Process 1: text_1 + argument_1 -> aspect_prompt_1 */
export function aspectPrompt(text: string, argument: string): string {
  return `A writer is planning an argumentative essay.

Writer's text so far:
"""${LIMIT(text)}"""

The writer selected this argument to develop:
"""${argument}"""

Recommend 4 high-level aspects (writing goals) the writer could address to support this argument, e.g. a perspective, a dimension, or a line of reasoning. Each aspect is a short phrase (3-10 words), distinct from the others.

Reply with JSON: {"aspects": ["...", "..."]}`;
}

/** Process 1: text_1 + argument_1 + one selected aspect -> one of discussion_prompts_1* */
export function discussionPrompt(text: string, argument: string, aspect: string): string {
  return `A writer is planning an argumentative essay.

Writer's text so far:
"""${LIMIT(text)}"""

Argument being developed: """${argument}"""
Aspect chosen to support it: """${aspect}"""

Recommend 3 concrete discussion points the writer could make under this aspect. Each point is one sentence stating a specific claim or idea (not a full paragraph).

Reply with JSON: {"points": ["...", "...", "..."]}`;
}

/** Process 6: outline_1 + draft_1 + goal_focus_1 -> elaboration_prompt_1 */
export function elaborationPrompt(outlineText: string, draftText: string, goal: string, goalAncestors: { text: string; kind: string }[]): string {
  return `A writer is refining the plan of an argumentative essay.

Current outline:
${LIMIT(outlineText, 4000)}

Current draft:
"""${LIMIT(draftText, 4000)}"""

The writer wants to elaborate this writing goal further:
"""${goal}"""
It sits under:
${chain(goalAncestors)}

Recommend 4 sub-aspects that would deepen this goal. Avoid repeating goals already in the outline. Each is a short phrase (3-10 words).

Reply with JSON: {"aspects": ["...", "..."]}`;
}

/** Process 6: outline_1 + draft_1 + goal_focus_1 + one selected elaboration aspect -> one of elaboration_discussion_prompts_1* */
export function elaborationDiscussionPrompt(outlineText: string, draftText: string, goal: string, aspect: string): string {
  return `A writer is refining the plan of an argumentative essay.

Current outline:
${LIMIT(outlineText, 4000)}

Current draft:
"""${LIMIT(draftText, 3000)}"""

Goal being elaborated: """${goal}"""
Sub-aspect chosen: """${aspect}"""

Recommend 3 concrete discussion points for this sub-aspect. Each is one sentence.

Reply with JSON: {"points": ["...", "...", "..."]}`;
}

/**
 * Processes 4, 5, 7, 9, 10: one component-specific prompt per outline node (draft_prompts_1*,
 * revised_draft_prompts_1*, counterargument_draft_prompts_1*, evidence_draft_prompts_1*, dependency_draft_prompt_1).
 * Includes parent-node content where applicable.
 */
export function draftPrompt(item: DraftRequestItem): string {
  const ctx = `The component belongs under this chain of writing goals:
${chain(item.ancestors)}`;
  let task: string;
  switch (item.kind) {
    case "claim":
      task = `Write an opening paragraph (3-4 sentences) that introduces the topic and states this main claim as the thesis: """${item.text}"""`;
      break;
    case "aspect":
      task = `Write a short transitional paragraph (2-3 sentences) that introduces this aspect of the argument and how it supports its parent goal: """${item.text}"""`;
      break;
    case "counterargument":
      task = `Write a paragraph (3-5 sentences) that fairly presents this counterargument and then rebuts it in support of the parent claim: """${item.text}"""`;
      break;
    case "evidence":
      task = `Write a paragraph (3-5 sentences) that supports the parent goal using ${evidenceLabel(item.evidenceType)}: """${item.text}"""`;
      break;
    default:
      task = `Write a body paragraph (3-5 sentences) that develops this writing goal: """${item.text}"""`;
  }
  const dep = item.dependency
    ? "\nA higher-level goal above this component was just changed; make sure the paragraph is consistent with the chain shown above."
    : "";
  return `You are drafting one component of an argumentative essay as a quick prototype.

${ctx}

${task}${dep}

Write plain prose only, no headings, no lists, and do not invent precise statistics or citations; use placeholders like [statistic] if needed.

Reply with JSON: {"text": "..."}`;
}

function evidenceLabel(t?: EvidenceType): string {
  switch (t) {
    case "ethos":
      return "an appeal to credibility or authority (ethos)";
    case "pathos":
      return "an appeal to emotion or values (pathos)";
    case "logos":
      return "logical reasoning or data (logos)";
    case "example":
      return "a concrete example";
    default:
      return "evidence";
  }
}

/** Process 7: outline_1 + draft_1 + counterargument_focus_1 -> counterargument_prompt_1 */
export function counterargumentPrompt(outlineText: string, draftText: string, goal: string, block: string): string {
  return `A writer is drafting an argumentative essay.

Outline:
${LIMIT(outlineText, 4000)}

Full draft:
"""${LIMIT(draftText, 4000)}"""

Selected component (goal: """${goal}"""):
"""${block}"""

Propose 3 strong counterarguments a skeptical reader might raise against the selected component. Each is one sentence stating the opposing claim.

Reply with JSON: {"counterarguments": ["...", "...", "..."]}`;
}

/** Process 9: outline_1 + draft_1 + evidence_focus_1 -> evidence_prompt_1 */
export function evidencePrompt(outlineText: string, draftText: string, goal: string, block: string): string {
  return `A writer is drafting an argumentative essay.

Outline:
${LIMIT(outlineText, 4000)}

Full draft:
"""${LIMIT(draftText, 4000)}"""

Selected component (goal: """${goal}"""):
"""${block}"""

Recommend supporting evidence for the selected component: one suggestion each for ethos (credibility/authority), pathos (emotion/values), logos (logic/data), and example (a concrete case). Each suggestion is one sentence describing what evidence to add; do not invent precise statistics.

Reply with JSON: {"evidence": [{"type": "ethos", "text": "..."}, {"type": "pathos", "text": "..."}, {"type": "logos", "text": "..."}, {"type": "example", "text": "..."}]}`;
}

/** Process 8: draft_1 + fallacy_focus_1 -> fallacy_prompt_1 */
export function fallacyPrompt(draftText: string, block: string): string {
  return `You are reviewing the reasoning in an argumentative essay.

Full draft (context):
"""${LIMIT(draftText, 5000)}"""

Selected component to evaluate:
"""${block}"""

Identify potential logical fallacies or weaknesses in the selected component (e.g. hasty generalization, slippery slope, false dilemma, appeal to emotion, circular reasoning, unsupported claim). For each, name it and explain in 1-2 sentences how it applies to specific wording in the component. Return at most 4; return an empty list if the reasoning is sound.

Reply with JSON: {"fallacies": [{"name": "...", "explanation": "..."}]}`;
}

/** Process 8: draft_1 + fallacy_focus_1 + selected_fallacies_1 -> fallacy_revision_prompt_1 */
export function fallacyRevisionPrompt(draftText: string, block: string, selected: Fallacy[]): string {
  return `You are helping a writer fix weaknesses in an argumentative essay.

Full draft (context):
"""${LIMIT(draftText, 4000)}"""

Component to revise:
"""${block}"""

Weaknesses to address:
${selected.map((f) => `- ${f.name}: ${f.explanation}`).join("\n")}

Write 3 different revised versions of the component that address these weaknesses while keeping its point, voice, and approximate length.

Reply with JSON: {"revisions": ["...", "...", "..."]}`;
}

/** Process 10: outline_8 + draft_1 + dependent_node_1 -> dependency_prompt_1 */
export function dependencyPrompt(outlineText: string, draftText: string, nodeText: string, nodeAncestors: { text: string; kind: string }[]): string {
  return `A writer changed a goal in the outline of an argumentative essay. A component under it may no longer fit.

Updated outline:
${LIMIT(outlineText, 4000)}

Current draft:
"""${LIMIT(draftText, 3000)}"""

Affected component: """${nodeText}"""
Its updated chain of parent goals:
${chain(nodeAncestors)}

Recommend 3 replacement topics for the affected component that fit its updated parent goals. Each is one sentence or short phrase.

Reply with JSON: {"topics": ["...", "...", "..."]}`;
}

/** Process 12: outline_1 + draft_1 + alternative_focus_1 -> alternative_prompt_1 */
export function alternativePrompt(goal: string, goalAncestors: { text: string; kind: string }[], block: string): string {
  return `A writer wants alternative versions of one component of an argumentative essay.

Writing goal of the component: """${goal}"""
Parent goals:
${chain(goalAncestors)}

Current text:
"""${block}"""

Write 3 alternative versions that pursue the same goal with different wording, structure, or angle. Keep each at a similar length.

Reply with JSON: {"alternatives": ["...", "...", "..."]}`;
}

/** Process 13: refinement_block + refinement_instruction -> refinement_prompt (conversation history included) */
export function refinementPrompt(block: string, instruction: string, history: { instruction: string; text: string }[]): string {
  const hist = history.length
    ? `Earlier rounds of this conversation:\n${history.map((h, i) => `${i + 1}. Instruction: ${h.instruction}\n   Result: ${h.text}`).join("\n")}\n\n`
    : "";
  return `You are revising one paragraph of an argumentative essay according to the writer's instructions.

${hist}Current version of the paragraph:
"""${block}"""

Writer's instruction:
"""${instruction}"""

Return the revised paragraph only.

Reply with JSON: {"text": "..."}`;
}
