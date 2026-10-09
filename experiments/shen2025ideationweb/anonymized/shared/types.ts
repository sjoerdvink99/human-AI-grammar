import { z } from "zod";

// r8 — instruction categorical: kind of a node
export const NODE_KINDS = ["idea", "question", "example", "counterpoint", "note"] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

// r5 — instruction categorical: strategy for whole-map expansion
export const EXPAND_STRATEGIES = ["broaden", "deepen", "challenge", "connect"] as const;
export type ExpandStrategy = (typeof EXPAND_STRATEGIES)[number];
export const STRATEGY_HELP: Record<ExpandStrategy, string> = {
  broaden: "Add a new top-level branch the map is missing",
  deepen: "Add depth under the least-developed branch",
  challenge: "Add a counterpoint to an existing idea",
  connect: "Link two existing ideas that relate across branches",
};

// r15 — instruction categorical: relation of a human-written node to the selected node
export const RELATION_TYPES = ["elaborates", "supports", "contradicts", "example-of", "related-to"] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

// r19 — instruction categorical: export format
export const EXPORT_FORMATS = ["png", "jpg", "svg"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

const title = z.string().trim().min(1).max(80);
const description = z.string().trim().max(400);

// r3 / r13 children — artifact record
export const IdeaRecordSchema = z.object({
  title,
  description,
  kind: z.enum(NODE_KINDS),
});
export type IdeaRecord = z.infer<typeof IdeaRecordSchema>;

// r3* — collection of idea records
export const IdeaListSchema = z.object({ ideas: z.array(IdeaRecordSchema).min(3).max(10) });

// r7 — artifact record: one expansion of the map
export const ExpansionRecordSchema = z.object({
  action: z.enum(["add", "link"]),
  parentId: z.string().optional(),
  sourceId: z.string().optional(),
  targetId: z.string().optional(),
  title: z.string().max(80).optional(),
  description: z.string().max(400).optional(),
  kind: z.enum(NODE_KINDS).optional(),
  relation: z.string().max(40).optional(),
  rationale: z.string().max(400),
});
export type ExpansionRecord = z.infer<typeof ExpansionRecordSchema>;

// r13 — artifact record: children for the selected node
export const ChildrenRecordSchema = z.object({ children: z.array(IdeaRecordSchema).min(1).max(8) });
export type ChildrenRecord = { parentId: string; children: IdeaRecord[] };

// r17* — artifact numeric*: semantic feature vectors (model_2)
export const VECTOR_DIMS = 16;
export const VectorsSchema = z.object({
  dimensions: z.array(z.string()).length(VECTOR_DIMS),
  vectors: z.array(z.array(z.number().min(0).max(1)).length(VECTOR_DIMS)).length(2),
});
export type Vectors = z.infer<typeof VectorsSchema>;

// r4 — artifact graph
export interface MapNode {
  id: string;
  title: string;
  description: string;
  kind: NodeKind | "root";
  origin: "model" | "human";
  score?: number; // r18 attached to human nodes from process 5
}
export interface MapEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  weight?: number;
  crossLink?: boolean;
}
export interface IdeaGraph {
  nodes: MapNode[];
  edges: MapEdge[];
}

// r10 / r14 / r21 / r24 — selection record
export interface Selection {
  nodeIds: string[];
}

// r25 — artifact record: a note extracted from a node
export interface NoteRecord {
  id: string;
  nodeId: string;
  title: string;
  kind: string;
  description: string;
  parentTitle?: string;
  neighbors: string[];
  text: string; // the user's own notes, edited in process 9
  updatedAt: string;
}

// Response wrapper: every model endpoint returns the composed prompt too, so r2/r6/r12 stay inspectable.
export interface ModelResponse<T> {
  prompt: string;
  output: T;
}
