// [tool_1 compose] steps: build model prompts only from the representations in the preceding state.
import { findNode, graphOutline, childrenOf, ROOT_ID } from "../shared/tools";
import { NODE_KINDS, STRATEGY_HELP, VECTOR_DIMS, type ExpandStrategy, type IdeaGraph } from "../shared/types";

export const SYSTEM_MODEL_1 =
  "You are an idea-mapping assistant that helps a person explore a topic as a map of ideas. " +
  "Ideas are concise (title of at most 8 words, one or two sentence description), concrete, and non-redundant. " +
  "Respond only with the requested structured output.";

export const SYSTEM_MODEL_2 =
  "You are a semantic encoder. You translate short texts into numeric feature vectors on shared, " +
  "named semantic dimensions so that their similarity can be computed. Respond only with the requested structured output.";

const ideaItemSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    description: { type: "string" },
    kind: { type: "string", enum: [...NODE_KINDS] },
  },
  required: ["title", "description", "kind"],
  additionalProperties: false,
};

// Process 1: r1 → r2
export function composeInitialPrompt(topic: string): string {
  return [
    `Topic to explore: """${topic}"""`,
    "",
    "Propose 6 distinct first-level branches for an idea map about this topic.",
    "Cover different angles (causes, approaches, stakeholders, risks, examples, open questions).",
    `Each idea has a kind from: ${NODE_KINDS.join(", ")}. Most should be "idea"; include at least one "question".`,
  ].join("\n");
}
export const ideaListJsonSchema = {
  type: "object",
  properties: { ideas: { type: "array", items: ideaItemSchema, minItems: 3, maxItems: 10 } },
  required: ["ideas"],
  additionalProperties: false,
};

// Process 2: r4 + r1 + r5 → r6
export function composeExpandPrompt(graph: IdeaGraph, topic: string, strategy: ExpandStrategy): string {
  const extra: Record<ExpandStrategy, string> = {
    broaden: `Use action "add" with parentId "${ROOT_ID}" for a new top-level branch not yet covered.`,
    deepen: 'Use action "add"; choose as parentId the node whose branch is least developed, and add one idea under it.',
    challenge: 'Use action "add" with kind "counterpoint"; choose as parentId the idea that most deserves critique; relation "contradicts".',
    connect:
      'Use action "link"; choose sourceId and targetId from existing node ids in different branches that are not yet linked; give a short relation label (2-4 words).',
  };
  return [
    `Topic: """${topic}"""`,
    "",
    "Current idea map (node ids in brackets):",
    graphOutline(graph),
    "",
    `Strategy: ${strategy} — ${STRATEGY_HELP[strategy]}.`,
    extra[strategy],
    "Make exactly one change. Only use node ids that appear above. Explain the choice briefly in rationale.",
  ].join("\n");
}
export const expansionJsonSchema = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["add", "link"] },
    parentId: { type: "string" },
    sourceId: { type: "string" },
    targetId: { type: "string" },
    title: { type: "string" },
    description: { type: "string" },
    kind: { type: "string", enum: [...NODE_KINDS] },
    relation: { type: "string" },
    rationale: { type: "string" },
  },
  required: ["action", "rationale"],
  additionalProperties: false,
};

// Process 4: r4 + r10 + r11 → r12
export function composeChildrenPrompt(graph: IdeaGraph, nodeId: string, count: number): string {
  const node = findNode(graph, nodeId);
  if (!node) throw new Error("Selected node not found");
  const existing = childrenOf(graph, nodeId).map((c) => `- ${c.title}`);
  return [
    "Idea map (node ids in brackets):",
    graphOutline(graph),
    "",
    `Selected node: [${node.id}] ${node.title}${node.description ? ` — ${node.description}` : ""}`,
    existing.length ? `It already has these children (do not repeat them):\n${existing.join("\n")}` : "It has no children yet.",
    "",
    `Generate exactly ${count} new child idea(s) that elaborate the selected node specifically, staying consistent with the map's root topic.`,
    `Each child has a kind from: ${NODE_KINDS.join(", ")}.`,
  ].join("\n");
}
export const childrenJsonSchema = (count: number) => ({
  type: "object",
  properties: { children: { type: "array", items: ideaItemSchema, minItems: count, maxItems: count } },
  required: ["children"],
  additionalProperties: false,
});

// Process 5 (model_2 translate): r16 + r14 (+ r4 context) → prompt for vectors r17*
export function composeVectorPrompt(selectedText: string, newText: string): string {
  return [
    `Define exactly ${VECTOR_DIMS} named semantic dimensions that together describe the meaning of both texts below`,
    "(mix dimensions they share and dimensions only one of them has).",
    `Then give each text a vector of ${VECTOR_DIMS} numbers in [0,1], one per dimension, in the same order:`,
    "vectors[0] for Text A, vectors[1] for Text B. Score honestly; unrelated texts should have different profiles.",
    "",
    `Text A (existing idea): """${selectedText}"""`,
    `Text B (new idea): """${newText}"""`,
  ].join("\n");
}
export const vectorsJsonSchema = {
  type: "object",
  properties: {
    dimensions: { type: "array", items: { type: "string" }, minItems: VECTOR_DIMS, maxItems: VECTOR_DIMS },
    vectors: {
      type: "array",
      minItems: 2,
      maxItems: 2,
      items: { type: "array", items: { type: "number", minimum: 0, maximum: 1 }, minItems: VECTOR_DIMS, maxItems: VECTOR_DIMS },
    },
  },
  required: ["dimensions", "vectors"],
  additionalProperties: false,
};
