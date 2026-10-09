// Types named after the design identifiers (see PLAN.md / README.md).
import { z } from "zod";

// r2: label categorical
export const LANGUAGES = [
  "python",
  "javascript",
  "typescript",
  "java",
  "c",
  "cpp",
  "go",
  "rust",
  "ruby",
  "unknown",
] as const;
export type Language = (typeof LANGUAGES)[number];

// r3: artifact numeric
export interface CodeMetrics {
  lines: number;
  codeLines: number;
  functions: number;
  branches: number;
  loops: number;
  maxNesting: number;
  cyclomatic: number;
}

// r4: label categorical
export const COMPLEXITY_TIERS = ["simple", "moderate", "complex"] as const;
export type ComplexityTier = (typeof COMPLEXITY_TIERS)[number];

// r5 / r7 / r9: artifact graph
export const NODE_KINDS = ["start", "end", "process", "decision", "loop", "io", "call", "group"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const FlowNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(NODE_KINDS),
  label: z.string().min(1).max(120),
  code: z.string().max(2000).default(""),
});
export const FlowEdgeSchema = z.object({
  source: z.string().min(1),
  target: z.string().min(1),
  label: z.string().max(40).optional(),
});
export const FlowchartSchema = z.object({
  title: z.string().max(120).default(""),
  nodes: z.array(FlowNodeSchema).max(80),
  edges: z.array(FlowEdgeSchema).max(200),
});
export type FlowNode = z.infer<typeof FlowNodeSchema> & { members?: FlowNode[] };
export type FlowEdge = z.infer<typeof FlowEdgeSchema>;
export interface Flowchart {
  title: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

export const emptyFlowchart = (): Flowchart => ({ title: "", nodes: [], edges: [] });

// r6: instruction record
export const DETAIL_LEVELS = ["overview", "standard", "detailed"] as const;
export const GenConfigSchema = z.object({
  candidateCount: z.number().int().min(1).max(5),
  detail: z.enum(DETAIL_LEVELS),
  direction: z.enum(["TB", "LR"]),
  focus: z.string().max(300),
});
export type GenConfig = z.infer<typeof GenConfigSchema>;
export const defaultGenConfig: GenConfig = {
  candidateCount: 3,
  detail: "standard",
  direction: "TB",
  focus: "",
};

// Request / response of process 2's model step
export interface GenerateRequest {
  flowchart: Flowchart; // r5_1
  code: string; // r1_1
  complexity: ComplexityTier; // r4_1
  config: GenConfig; // r6_1
}
export interface GenerateResponse {
  candidates: Flowchart[]; // r7_1*
  scores: number[]; // r8_1*
  rationales: string[];
  warnings: string[];
}

// r10: artifact formal *
export interface CodePart {
  id: string;
  name: string;
  startLine: number; // 1-based inclusive
  endLine: number; // inclusive
  code: string;
}

// r11: selection formal *
export interface SnippetSelection {
  nodeId: string;
  code: string;
}

// r12: instruction record
export const OBJECTIVES = ["cohesion", "compactness", "coverage"] as const;
export type Objective = (typeof OBJECTIVES)[number];
export interface GroupQuery {
  hops: number; // 0..3
  maxSize: number; // 2..30
  objective: Objective;
}
export const defaultGroupQuery: GroupQuery = { hops: 1, maxSize: 8, objective: "cohesion" };

// r13 / r14 / r16 / r17: selection graph (node ids referring into r5)
export interface SubgraphSel {
  id: string;
  nodeIds: string[];
  origin: string; // how it was produced, for display
}

// r15: evaluation numeric * (with breakdown for display)
export interface SubgraphScore {
  score: number;
  cohesion: number;
  compactness: number;
  coverage: number;
}
