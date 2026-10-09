// Model operations from design.json. One prompt per [model op], built only from the preceding state.
import { callModel } from "./llm.ts";
import { checkPythonSyntax } from "./execute.ts";
import { findNode, treeToOutline } from "../shared/tools.ts";
import type { Correspondence, PromptTree, StepMapping } from "../shared/types.ts";

const CODE_SCHEMA = {
  type: "object",
  properties: { code: { type: "string", description: "complete Python source" } },
  required: ["code"],
  additionalProperties: false,
};

function stripFences(code: string): string {
  const m = code.match(/^\s*```(?:python|py)?\s*\n([\s\S]*?)\n```\s*$/);
  return (m ? m[1] : code).replace(/\s+$/, "") + "\n";
}

function numbered(code: string): string {
  return code
    .split("\n")
    .map((l, i) => `${String(i + 1).padStart(4)} | ${l}`)
    .join("\n");
}

/** Calls the model for code and validates it parses as Python; one retry with the error fed back. */
async function codeCall(op: string, system: string, prompt: string): Promise<string> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer did not parse as Python:\n${lastErr}\nReturn corrected code.`;
    const out = await callModel<{ code: string }>({ op, system, prompt: p, schema: CODE_SCHEMA });
    const code = stripFences(String(out.code ?? ""));
    if (!code.trim()) {
      lastErr = "empty code";
      continue;
    }
    const err = await checkPythonSyntax(code);
    if (!err) return code;
    lastErr = err;
  }
  throw new Error(`Model produced invalid Python (${lastErr})`);
}

const CODER_SYSTEM =
  "You are a careful Python data-analysis programmer. You write clear pandas/matplotlib code that implements " +
  "exactly the user's hierarchical analysis steps. Respond only through the required JSON schema.";

// ---------------------------------------------------------------- P1 [model generate]~
// generation_prompt_1 -> code_1
export function generateCode(generationPrompt: string): Promise<string> {
  return codeCall("generate-code", CODER_SYSTEM, `${generationPrompt}\n\nWrite the complete program.`);
}

// ---------------------------------------------------------------- P2 [model decompose]~
// prompt_tree_1 + code_1 -> step_mappings_1*
export async function decomposeCode(tree: PromptTree, code: string): Promise<StepMapping[]> {
  const schema = {
    type: "object",
    properties: {
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            step: { type: "string", description: "short imperative description of what this code segment does" },
            startLine: { type: "integer" },
            endLine: { type: "integer" },
            nodeId: { type: ["string", "null"], description: "id of the outline step implemented, or null" },
            parentId: { type: ["string", "null"], description: "if nodeId is null: id of the outline step this belongs under, or null for top level" },
          },
          required: ["step", "startLine", "endLine", "nodeId", "parentId"],
          additionalProperties: false,
        },
      },
    },
    required: ["steps"],
    additionalProperties: false,
  };
  const prompt =
    `OUTLINE (each step has an id)\n${treeToOutline(tree)}\n\nCODE (with line numbers)\n${numbered(code)}\n\n` +
    "Decompose the code into consecutive, non-overlapping segments that each perform one analysis step " +
    "(ignore blank lines; imports may be their own segment). For each segment give its line range and the id of the " +
    "most specific outline step it implements. If a segment implements none of the outline steps (e.g. an implicit " +
    "data-cleaning step), set nodeId to null, write a short step description, and set parentId to the outline step it " +
    "belongs under (or null).";
  const out = await callModel<{ steps: StepMapping[] }>({
    op: "decompose-code",
    system: "You align analysis code with the natural-language plan it implements. Respond only via the JSON schema.",
    prompt,
    schema,
  });
  const lineCount = code.split("\n").length;
  // validation: ids must exist, lines must be inside the code
  return (out.steps ?? [])
    .filter((s) => typeof s.step === "string" && Number.isInteger(s.startLine) && Number.isInteger(s.endLine))
    .filter((s) => s.startLine >= 1 && s.startLine <= lineCount)
    .map((s) => ({
      ...s,
      endLine: Math.min(Math.max(s.endLine, s.startLine), lineCount),
      nodeId: s.nodeId && findNode(tree, s.nodeId) ? s.nodeId : null,
      parentId: s.parentId && findNode(tree, s.parentId) ? s.parentId : null,
    }));
}

// ---------------------------------------------------------------- P3 [model generate]~
// prompt_tree_2 + code_1 -> completion_1
export async function generateCompletion(tree: PromptTree, code: string, nodeId: string): Promise<string> {
  const node = findNode(tree, nodeId);
  if (!node) throw new Error("unknown step");
  const prompt =
    `OUTLINE\n${treeToOutline(tree)}\n\nCURRENT CODE\n${code || "(none yet)"}\n\n` +
    `The user is writing outline step [id=${nodeId}], which currently reads:\n"${node.text}"\n\n` +
    "Suggest the text that should follow, continuing the step so it becomes a precise, implementable instruction " +
    "(e.g. add the columns, aggregation, chart type, or filter that fits the data and the rest of the outline). " +
    "Return only the continuation to append (start with a space if needed), at most 25 words. " +
    "If the step text is empty, return a full new step that logically comes next.";
  const out = await callModel<{ completion: string }>({
    op: "generate-completion",
    system: "You are an autocomplete engine for analysis plans. Respond only via the JSON schema.",
    prompt,
    schema: {
      type: "object",
      properties: { completion: { type: "string" } },
      required: ["completion"],
      additionalProperties: false,
    },
  });
  const c = String(out.completion ?? "").replace(/\s+/g, " ");
  if (!c.trim()) throw new Error("empty completion");
  return node.text && !/\s$/.test(node.text) && !/^[\s,.;:]/.test(c) ? ` ${c.trimStart()}` : c;
}

// ---------------------------------------------------------------- P3/P4/P7 [model modify]~
// prompt_tree_(n+1) + code_n -> code_(n+1)
export function modifyCode(previousTree: PromptTree, tree: PromptTree, code: string): Promise<string> {
  const prompt =
    `PREVIOUS OUTLINE (the current code implements this)\n${treeToOutline(previousTree, false)}\n\n` +
    `NEW OUTLINE (the user edited it)\n${treeToOutline(tree, false)}\n\n` +
    `CURRENT CODE\n${code}\n\n` +
    "Update the code so it implements the NEW OUTLINE. Change only what the outline edits require; keep all other " +
    "lines exactly as they are (including manual edits). Keep the conventions: `df` is preloaded, no plt.show(), " +
    "one comment line per step. Return the complete updated program.";
  return codeCall("modify-code", CODER_SYSTEM, prompt);
}

// ---------------------------------------------------------------- P4 [model generate]~
// prompt_tree_3 + code_2 -> recommendations_1*
export async function generateRecommendations(tree: PromptTree, code: string): Promise<string[]> {
  const prompt =
    `OUTLINE\n${treeToOutline(tree, false)}\n\nCODE\n${code}\n\n` +
    "Recommend 4 useful next analysis steps the user could add to this outline. Each must be one concrete, " +
    "implementable instruction (max 20 words) that is not already covered.";
  const out = await callModel<{ recommendations: string[] }>({
    op: "generate-recommendations",
    system: "You are a data-analysis mentor suggesting next steps. Respond only via the JSON schema.",
    prompt,
    schema: {
      type: "object",
      properties: { recommendations: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 6 } },
      required: ["recommendations"],
      additionalProperties: false,
    },
  });
  const recs = (out.recommendations ?? []).map((r) => String(r).trim()).filter(Boolean);
  if (!recs.length) throw new Error("no recommendations returned");
  return [...new Set(recs)].slice(0, 6);
}

// ---------------------------------------------------------------- P5 [model match]
// prompt_tree_4 + code_3 + selected_phrase_1 -> correspondences_1*
export async function matchPhrase(tree: PromptTree, code: string, nodeId: string, phrase: string): Promise<Correspondence[]> {
  const node = findNode(tree, nodeId);
  const prompt =
    `OUTLINE\n${treeToOutline(tree, false)}\n\nCODE (with line numbers)\n${numbered(code)}\n\n` +
    `In the step "${node?.text ?? ""}", the user selected the phrase: "${phrase}"\n\n` +
    "Return the code line ranges that implement exactly this phrase (as narrow as possible), each with a short " +
    "explanation (max 15 words) of how those lines realise it. Return an empty list if nothing corresponds.";
  const out = await callModel<{ correspondences: Correspondence[] }>({
    op: "match-phrase",
    system: "You link phrases in an analysis plan to the code lines that implement them. Respond only via the JSON schema.",
    prompt,
    schema: {
      type: "object",
      properties: {
        correspondences: {
          type: "array",
          items: {
            type: "object",
            properties: {
              startLine: { type: "integer" },
              endLine: { type: "integer" },
              explanation: { type: "string" },
            },
            required: ["startLine", "endLine", "explanation"],
            additionalProperties: false,
          },
        },
      },
      required: ["correspondences"],
      additionalProperties: false,
    },
  });
  const lineCount = code.split("\n").length;
  return (out.correspondences ?? []).filter(
    (c) => Number.isInteger(c.startLine) && c.startLine >= 1 && c.startLine <= lineCount && c.endLine >= c.startLine,
  );
}
