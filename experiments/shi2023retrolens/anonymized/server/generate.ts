// Process 2, step 1: (r5_1 flowchart) + (r1_1 code) + (r4_1 complexity) + (r6_1 genConfig)
//   -> [model generate]~ -> (r7_1 candidates)* + (r8_1 candidateScores)*
import { z } from "zod";
import { callModel } from "./model";
import { sanitizeFlowchart } from "../src/shared/tools/graphEngine";
import {
  FlowchartSchema,
  NODE_KINDS,
  type Flowchart,
  type GenerateRequest,
  type GenerateResponse,
} from "../src/shared/types";

const SYSTEM = `You convert source code into control-flow flowcharts.
Each flowchart is a directed graph. Node kinds:
- start / end: entry and exit points (exactly one start; one or more ends)
- process: a computation or assignment step
- decision: a condition; its outgoing edges must be labelled (e.g. "yes"/"no", "true"/"false", case values)
- loop: a loop header; label the edge into the body "repeat" and the exit edge "done"
- io: input/output (reading, printing, returning to caller)
- call: a call to another function shown as one step
Every node's "code" field must contain the exact source lines it represents (copied verbatim, may be abbreviated with "..." for long blocks); use "" for start/end.
Labels are short (max ~8 words), in plain language.
Node ids are short unique snake_case strings. Edges only reference existing node ids.
Produce genuinely different candidates (e.g. different granularity, different treatment of helper functions, different grouping), and give each an honest quality score in [0,1] for how faithfully and readably it represents the code.`;

const DETAIL_HINT = {
  overview: "Overview: 4-10 nodes; summarise whole blocks and functions into single steps.",
  standard: "Standard: 8-20 nodes; one node per meaningful statement group, every branch and loop shown.",
  detailed: "Detailed: 15-40 nodes; close to statement level.",
} as const;

const TIER_HINT = {
  simple: "The code is simple: a single flat flowchart is appropriate.",
  moderate: "The code is moderately complex: keep helper functions as 'call' nodes unless the detail level asks otherwise.",
  complex: "The code is complex: favour readability; summarise deep nesting and represent helper functions as 'call' nodes.",
} as const;

const responseJsonSchema = {
  type: "object",
  properties: {
    candidates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          rationale: { type: "string" },
          score: { type: "number" },
          nodes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                kind: { type: "string", enum: [...NODE_KINDS.filter((k) => k !== "group")] },
                label: { type: "string" },
                code: { type: "string" },
              },
              required: ["id", "kind", "label", "code"],
            },
          },
          edges: {
            type: "array",
            items: {
              type: "object",
              properties: {
                source: { type: "string" },
                target: { type: "string" },
                label: { type: "string" },
              },
              required: ["source", "target"],
            },
          },
        },
        required: ["title", "rationale", "score", "nodes", "edges"],
      },
    },
  },
  required: ["candidates"],
};

const ResponseSchema = z.object({
  candidates: z.array(
    FlowchartSchema.extend({
      rationale: z.string().default(""),
      score: z.number(),
    }),
  ),
});

function graphForPrompt(fc: Flowchart): string {
  return JSON.stringify({
    title: fc.title,
    nodes: fc.nodes.map(({ id, kind, label }) => ({ id, kind, label })),
    edges: fc.edges,
  });
}

export function buildGeneratePrompt(req: GenerateRequest): string {
  const { flowchart, code, complexity, config } = req;
  const parts = [
    `Generate exactly ${config.candidateCount} candidate flowchart(s) for the code below.`,
    DETAIL_HINT[config.detail],
    TIER_HINT[complexity],
    `Complexity tier (assigned by a static analyser): ${complexity}.`,
    `Layout direction the user will view it in: ${config.direction === "TB" ? "top to bottom" : "left to right"}.`,
  ];
  if (config.focus.trim()) parts.push(`User focus: ${config.focus.trim()}`);
  if (flowchart.nodes.length)
    parts.push(
      `There is a current flowchart. Treat it as the starting point: candidates should improve on it while staying recognisable.\nCURRENT FLOWCHART:\n${graphForPrompt(flowchart)}`,
    );
  parts.push(`CODE:\n\`\`\`\n${code}\n\`\`\``);
  return parts.join("\n\n");
}

export async function generateFlowcharts(req: GenerateRequest): Promise<GenerateResponse> {
  if (!req.code.trim()) throw new Error("no code to generate from");
  const raw = await callModel({ system: SYSTEM, prompt: buildGeneratePrompt(req), schema: responseJsonSchema });
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`model output failed validation: ${parsed.error.issues[0]?.message}`);

  const warnings: string[] = [];
  const candidates: Flowchart[] = [];
  const scores: number[] = [];
  const rationales: string[] = [];
  parsed.data.candidates.slice(0, req.config.candidateCount).forEach((c, i) => {
    const { flowchart, warnings: w } = sanitizeFlowchart({ title: c.title, nodes: c.nodes, edges: c.edges });
    if (flowchart.nodes.length < 2) {
      warnings.push(`candidate ${i + 1} had fewer than 2 valid nodes and was discarded`);
      return;
    }
    warnings.push(...w.map((x) => `candidate ${i + 1}: ${x}`));
    candidates.push(flowchart);
    scores.push(Math.max(0, Math.min(1, c.score)));
    rationales.push(c.rationale);
  });
  if (!candidates.length) throw new Error("model produced no valid flowchart");
  if (candidates.length < req.config.candidateCount)
    warnings.push(`asked for ${req.config.candidateCount} candidates, got ${candidates.length}`);
  return { candidates, scores, rationales, warnings };
}
