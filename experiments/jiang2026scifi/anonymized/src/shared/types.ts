import { z } from "zod";

// r1: artifact graph — the concept map
export interface ConceptNode {
  id: string;
  label: string;
  description: string;
  /** dataset columns this concept is linked to */
  columns: string[];
  parentId: string | null;
  childIds: string[];
  /** where the node came from */
  origin: "seed" | "human" | "data" | "knowledge";
}
export interface ConceptMap {
  rootId: string;
  nodes: Record<string, ConceptNode>;
}

// r2: artifact tabular — the dataset
export interface Dataset {
  name: string;
  columns: string[];
  rows: string[][];
}

// r4: instruction record — request for data-grounded suggestions
export const DataRequestSchema = z.object({
  kind: z.enum(["children", "siblings"]),
  count: z.number().int().min(1).max(10),
  note: z.string().max(500),
});
export type DataRequest = z.infer<typeof DataRequestSchema>;

// r9: instruction record — request for knowledge-grounded suggestions
export const KnowledgeRequestSchema = z.object({
  kind: z.enum(["children", "siblings"]),
  count: z.number().int().min(1).max(10),
  perspective: z.string().max(500),
});
export type KnowledgeRequest = z.infer<typeof KnowledgeRequestSchema>;

// r14: instruction record — request to operationalize a concept
export const OperationalizeRequestSchema = z.object({
  goal: z.string().max(500),
  outputType: z.enum(["number", "category", "boolean"]),
  candidates: z.number().int().min(1).max(5),
});
export type OperationalizeRequest = z.infer<typeof OperationalizeRequestSchema>;

// r5: artifact record — the selected node in its graph context
export interface NodeContext {
  node: { id: string; label: string; description: string; columns: string[] };
  path: string[];
  children: string[];
  siblings: string[];
}

// r6: artifact record — dataset evidence matched to the node context
export interface ColumnEvidence {
  name: string;
  score: number;
  kind: "numeric" | "categorical" | "text";
  distinct: number;
  summary: string;
  samples: string[];
}
export interface DataEvidence {
  datasetName: string;
  rowCount: number;
  matchedColumns: ColumnEvidence[];
  sampleRows: Record<string, string>[];
}

// r7: artifact record — facets the model extracts from context + evidence
export const DataFacetsSchema = z.object({
  facets: z
    .array(z.object({ name: z.string().min(1), evidence: z.string(), columns: z.array(z.string()) }))
    .min(1),
});
export type DataFacets = z.infer<typeof DataFacetsSchema>;

// r8 / r12: artifact record* — suggested concept nodes
export const SuggestionSchema = z.object({
  label: z.string().min(1).max(80),
  description: z.string().max(400),
  columns: z.array(z.string()).default([]),
  rationale: z.string().max(400),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;
export const SuggestionListSchema = z.object({ suggestions: z.array(SuggestionSchema).min(1) });

// r10 / r11: artifact language*
export const TermListSchema = z.object({ terms: z.array(z.string().min(1).max(80)).min(1) });

// r15: artifact record — concept specification extracted from the finished map
export interface ConceptSpec {
  label: string;
  description: string;
  path: string[];
  columns: { name: string; kind: string; samples: string[] }[];
  childConcepts: { label: string; description: string }[];
}

// r16: artifact record* — candidate code
export const CodeCandidateSchema = z.object({
  title: z.string().min(1).max(100),
  approach: z.string().max(600),
  code: z.string().min(1).max(4000),
});
export type CodeCandidate = z.infer<typeof CodeCandidateSchema>;
export const CodeCandidateListSchema = z.object({ candidates: z.array(CodeCandidateSchema).min(1) });

// r17: evaluation record
export const CodeEvaluationSchema = z.object({
  scores: z.array(
    z.object({
      index: z.number().int().min(0),
      validity: z.number().min(0).max(10),
      fidelity: z.number().min(0).max(10),
      comment: z.string(),
    }),
  ),
  bestIndex: z.number().int().min(0),
});
export type CodeEvaluation = z.infer<typeof CodeEvaluationSchema>;

export interface ExecutionResult {
  ok: boolean;
  error?: string;
  values: (string | number | boolean | null)[];
  errorsPerRow: number;
  summary: string;
}

export interface OperationalizeRound {
  round: number;
  candidates: CodeCandidate[]; // r16
  evaluation: CodeEvaluation; // r17
  execution: ExecutionResult;
  accepted: boolean;
}
