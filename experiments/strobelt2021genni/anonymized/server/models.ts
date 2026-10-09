// One function per model operation in the design. Prompts are built only from the
// representations in the state that precedes each step.
import { callModel } from "./llm";
import { flatten, renderRubric } from "../src/rubric";
import type { Example, GoldExample, Labeling, Refinement, Rule } from "../src/types";

function exampleBlock(ex: Example): string {
  const extra = Object.entries(ex.fields)
    .filter(([, v]) => v && v !== ex.text)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
  return `TEXT:\n${ex.text}${extra ? `\n\nOTHER FIELDS:\n${extra}` : ""}`;
}

function ensureLabel(label: string, labels: string[]): string {
  const hit = labels.find((l) => l.toLowerCase() === String(label).trim().toLowerCase());
  if (!hit) throw new Error(`label "${label}" is not in the label set`);
  return hit;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/**
 * [model_1 generate]~ — the labeler.
 * P1: (r1 + r2) -> r3 + r4 : dataset context (label set, gold examples), no rubric.
 * P5: (r1 + r8_3 + r14*) -> r15* + r16* : dataset context and rubric.
 * P6: (r8_3 + r18*) -> r19* + r20* : rubric only.
 */
export function labelExample(args: {
  example: Example;
  labels: string[];
  rubric?: Rule[];
  goldExamples?: GoldExample[];
}): Promise<Labeling> {
  const { example, labels, rubric, goldExamples } = args;
  const hasRubric = !!rubric && rubric.length > 0;
  const ruleIds = hasRubric ? flatten(rubric!).map((f) => f.rule.id) : [];
  const parts: string[] = [`Allowed labels: ${labels.join(", ")}`];
  if (goldExamples?.length) {
    parts.push(
      "Labeled examples from the same dataset:\n" +
        goldExamples.map((g) => `- "${g.text.slice(0, 300)}" => ${g.label}`).join("\n"),
    );
  }
  if (hasRubric) {
    parts.push(
      "Labeling rubric. Apply the rules in order; a refinement overrides its parent when it applies. " +
        "If no rule applies, use your best judgement.\n" +
        renderRubric(rubric!),
    );
  }
  parts.push(`Item to label:\n${exampleBlock(example)}`);
  parts.push(
    "Return a short rationale (1-3 sentences) explaining the label" +
      (hasRubric ? ", the ids of the rubric rules that apply to this item (empty if none)," : "") +
      " and exactly one label from the allowed labels.",
  );

  const schema = {
    type: "object",
    properties: {
      rationale: { type: "string" },
      label: { type: "string", enum: labels },
      matched_rule_ids: { type: "array", items: { type: "string" } },
    },
    required: ["rationale", "label", "matched_rule_ids"],
    additionalProperties: false,
  };

  return withRetry(async () => {
    const out = await callModel<{ rationale: string; label: string; matched_rule_ids?: string[] }>({
      role: "model_1",
      system: "You are a careful data annotator. You label one item at a time and explain your decision briefly.",
      prompt: parts.join("\n\n"),
      schema,
    });
    return {
      rationale: String(out.rationale ?? "").trim(),
      label: ensureLabel(out.label, labels),
      matchedRuleIds: (out.matched_rule_ids ?? []).filter((id) => ruleIds.includes(id)),
    };
  });
}

/** P2 [model_2 assign]: (r2 + r5) -> r6. Which label does the user's criterion imply? */
export function assignLabel(args: { example: Example; criterion: string; labels: string[] }): Promise<{ label: string; reason: string }> {
  const { example, criterion, labels } = args;
  return withRetry(async () => {
    const out = await callModel<{ label: string; reason: string }>({
      role: "model_2",
      system: "You map a labeling rule written by an annotator to the single category it implies.",
      prompt:
        `Allowed labels: ${labels.join(", ")}\n\n` +
        `The annotator wrote this rule while looking at the item below:\nRULE: ${criterion}\n\n` +
        `${exampleBlock(example)}\n\n` +
        "Which one allowed label should items matching this rule receive? Give a one-sentence reason.",
      schema: {
        type: "object",
        properties: { label: { type: "string", enum: labels }, reason: { type: "string" } },
        required: ["label", "reason"],
        additionalProperties: false,
      },
    });
    return { label: ensureLabel(out.label, labels), reason: String(out.reason ?? "") };
  });
}

/** P3 [model_1 generate]~: (r8_1 + r2 + r9 + r10) -> r11 + r12. Propose a refinement of the selected rule. */
export function refineRule(args: {
  example: Example;
  rubric: Rule[];
  path: Rule[];
  selected: Rule | null;
  labels: string[];
}): Promise<Refinement> {
  const { example, rubric, path, selected, labels } = args;
  const target = selected
    ? `The annotator selected rule [${selected.id}] "IF ${selected.criterion} THEN ${selected.label}" as the place to refine.`
    : "The annotator selected the top level of the rubric (no specific rule).";
  return withRetry(async () => {
    const out = await callModel<Refinement>({
      role: "model_1",
      system: "You are a careful data annotator who helps improve a labeling rubric.",
      prompt:
        `Allowed labels: ${labels.join(", ")}\n\n` +
        `Full rubric:\n${renderRubric(rubric) || "(empty)"}\n\n` +
        `Rules relevant to this item:\n${renderRubric(path) || "(none)"}\n\n` +
        `${exampleBlock(example)}\n\n${target}\n\n` +
        "Write ONE new refining rule (only the condition, without IF/THEN or the label; a concise condition, phrased like the existing rules, general enough to apply to " +
        "similar items, not only this one) that would sit " +
        (selected ? "under the selected rule" : "at the top level") +
        ", the label items matching it should get, and a one-sentence explanation.",
      schema: {
        type: "object",
        properties: {
          criterion: { type: "string" },
          label: { type: "string", enum: labels },
          explanation: { type: "string" },
        },
        required: ["criterion", "label", "explanation"],
        additionalProperties: false,
      },
    });
    // Keep only the condition: strip "IF … THEN label = x" scaffolding if the model echoed it.
    const criterion = String(out.criterion ?? "")
      .trim()
      .replace(/^if\s+/i, "")
      .replace(/\s+then\s+(label\s*=\s*)?\S+\s*\.?$/i, "")
      .trim();
    if (!criterion) throw new Error("empty criterion");
    return { criterion, label: ensureLabel(out.label, labels), explanation: String(out.explanation ?? "") };
  });
}
