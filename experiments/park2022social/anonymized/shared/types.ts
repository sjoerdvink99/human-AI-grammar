// Typed representations from design.json. Comments give the grammar identifier.
import { z } from 'zod';

/** r1 — instruction record: the brief that drives the whole map. */
export const BriefSchema = z.object({
  topic: z.string().trim().min(1, 'Topic is required').max(300),
  context: z.string().max(2000).default(''),
  branches: z.number().int().min(2).max(8),
  ideasPerBranch: z.number().int().min(2).max(5),
  detailsPerIdea: z.number().int().min(1).max(3),
});
export type Brief = z.infer<typeof BriefSchema>;

export const DEFAULT_BRIEF: Brief = {
  topic: '',
  context: '',
  branches: 4,
  ideasPerBranch: 3,
  detailsPerIdea: 2,
};

/** r11 — instruction record: how to expand a selected node (process 2). */
export const EXPAND_DIRECTIONS = ['deeper', 'examples', 'questions', 'risks'] as const;
export const ExpandSpecSchema = z.object({
  direction: z.enum(EXPAND_DIRECTIONS),
  count: z.number().int().min(1).max(6),
  guidance: z.string().max(1000).default(''),
});
export type ExpandSpec = z.infer<typeof ExpandSpecSchema>;

/** r30 — instruction record: how to produce alternative child sets for a node (process 5). */
export const VARIANT_ANGLES = ['mixed', 'practical', 'bold', 'contrarian'] as const;
export const VariantSpecSchema = z.object({
  variants: z.number().int().min(2).max(4),
  childrenPerVariant: z.number().int().min(2).max(5),
  angle: z.enum(VARIANT_ANGLES),
  guidance: z.string().max(1000).default(''),
});
export type VariantSpec = z.infer<typeof VariantSpecSchema>;

export type NodeKind = 'topic' | 'branch' | 'idea' | 'detail' | 'expansion' | 'user' | 'elaboration' | 'variant';

/** A node of an artifact graph (r7, r9, r14, r20, r27, r32). */
export interface TreeNode {
  id: string;
  text: string;
  kind: NodeKind;
  children: TreeNode[];
  /** Marks nodes added by the most recent step so the visual can highlight them. */
  fresh?: boolean;
}

/** r7* — one tree per branch; `expanded` records that process 2 has produced this tree (r14). */
export interface BranchTree {
  root: TreeNode;
  expanded?: boolean;
}

/** r10 / r16 — selection language: the clicked node inside a tree. */
export interface NodeSelection {
  treeIndex: number;
  nodeId: string;
  text: string;
  /** Texts from the branch root down to the node, for prompt context. */
  path: string[];
}

/** One round of process 1 (kept so earlier rounds can be revisited after the r1 loop). */
export interface Round {
  id: string;
  createdAt: number;
  brief: Brief; // r1
  branches: string[]; // r2*
  trees: BranchTree[]; // r7* (later versions r14 / r20 replace entries)
}

// ---- model output schemas (validated JSON) ----
export const StringListSchema = z.object({ items: z.array(z.string().trim().min(1).max(400)).min(1) });
export const NestedListSchema = z.object({
  groups: z.array(z.object({ parent: z.string(), items: z.array(z.string().trim().min(1).max(400)).min(1) })).min(1),
});
export const VariantsSchema = z.object({
  variants: z.array(z.object({ label: z.string().max(80), items: z.array(z.string().trim().min(1).max(400)).min(1) })).min(1),
});

// ---- API payloads ----
export interface PromptTrace {
  /** the composed instruction-language prompt (r3, r5, r12, ...) — shown in the prompt inspector */
  prompt: string;
}
export interface ExpandBriefResponse extends PromptTrace { branches: string[] }
export interface IdeasResponse extends PromptTrace { ideas: string[] }
export interface DetailsResponse extends PromptTrace { details: { idea: string; items: string[] }[] }
export interface ChildrenResponse extends PromptTrace { children: string[] }
export interface VariantsResponse extends PromptTrace { variants: { label: string; items: string[] }[] }
