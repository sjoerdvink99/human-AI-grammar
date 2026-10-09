// Request/response contracts between client and server. Responses are model outputs validated with zod.
import { z } from "zod";

const item = z.string().trim().min(1).max(600);

export const ListOut = z.object({ items: z.array(item).min(1).max(10) });
export type ListOut = z.infer<typeof ListOut>;

export const PointsOut = z.object({ points: z.array(item).min(1).max(8) });

export const FallaciesOut = z.object({
  fallacies: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        quote: z.string().trim().max(600),
        explanation: z.string().trim().min(1).max(800),
      }),
    )
    .max(6),
});
export type Fallacy = z.infer<typeof FallaciesOut>["fallacies"][number];

export const ParagraphOut = z.object({ paragraph: z.string().trim().min(1).max(3000) });

// ---- requests ----

export const AspectsReq = z.object({ text: z.string().min(1), argument: z.string().min(1) });
export const DiscussionPointsReq = z.object({
  argument: z.string().min(1),
  aspects: z.array(z.string().min(1)).min(1).max(10),
  text: z.string().optional(),
  draft: z.string().optional(),
});
export const FocusReq = z.object({ draft: z.string(), focus: z.string().min(1) });
export const FallacyRevisionsReq = z.object({
  draft: z.string(),
  focus: z.string().min(1),
  fallacies: z.array(z.object({ name: z.string(), quote: z.string(), explanation: z.string() })).min(1),
});
export const DraftBlocksReq = z.object({
  outline: z.any(),
  nodeIds: z.array(z.string()).min(1).max(40),
  draft: z.string().optional(),
});
export const ReplacementTopicsReq = z.object({
  outline: z.any(),
  parentId: z.string(),
  previousParentText: z.string(),
  nodeId: z.string(),
});
export const RefineReq = z.object({
  draft: z.string(),
  block: z.string().min(1),
  focus: z.string().min(1),
  instruction: z.string().min(1),
});

export interface AspectPointsOut {
  results: { aspect: string; points: string[] }[];
}
export interface DraftBlocksOut {
  blocks: { nodeId: string; text: string }[];
}
