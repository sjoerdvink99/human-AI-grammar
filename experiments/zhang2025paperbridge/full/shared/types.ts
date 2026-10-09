// Typed representations from design.json. Names follow the design identifiers (without version).
import { z } from "zod";

/** papers: metadata records of the researcher's retrieved publications */
export const PaperSchema = z.object({
  id: z.string(),
  title: z.string(),
  authors: z.string(),
  venue: z.string(),
  year: z.number().nullable(),
  citations: z.number(),
  abstract: z.string().optional(),
});
export type Paper = z.infer<typeof PaperSchema>;

/** paper_topics: topic categories assigned to the publications */
export const PaperTopicsSchema = z.object({
  categories: z.array(z.object({ id: z.string(), name: z.string().min(1) })),
  assignments: z.record(z.string(), z.string()), // paperId -> categoryId
});
export type PaperTopics = z.infer<typeof PaperTopicsSchema>;

/** framework: the chosen narrative structure type */
export const FRAMEWORKS = ["parallel", "linear", "coordinate", "circular"] as const;
export const FrameworkSchema = z.enum(FRAMEWORKS);
export type Framework = z.infer<typeof FrameworkSchema>;

export const FRAMEWORK_INFO: Record<Framework, { label: string; blurb: string; minClusters: number; maxClusters: number }> = {
  parallel: {
    label: "Parallel",
    blurb: "Independent, co-equal research threads that each support the overall contribution.",
    minClusters: 2,
    maxClusters: 4,
  },
  linear: {
    label: "Linear",
    blurb: "An ordered progression: each theme builds on the previous one (e.g. understand → build → evaluate).",
    minClusters: 2,
    maxClusters: 5,
  },
  coordinate: {
    label: "Coordinate",
    blurb: "A core theme at the centre with satellite themes that coordinate around and extend it (first cluster is the core).",
    minClusters: 3,
    maxClusters: 5,
  },
  circular: {
    label: "Circular",
    blurb: "A cycle: themes feed into each other and the last loops back to the first.",
    minClusters: 3,
    maxClusters: 5,
  },
};

/** One thematic cluster within a perspective. */
export const ClusterSchema = z.object({
  id: z.string(),
  theme: z.string().min(1),
  description: z.string(),
  paperIds: z.array(z.string()),
});
export type Cluster = z.infer<typeof ClusterSchema>;

/** candidate_perspectives / sparks / topdown_perspective / bottomup_perspective */
export const PerspectiveSchema = z.object({
  id: z.string(),
  source: z.enum(["topdown", "bottomup"]),
  framework: FrameworkSchema,
  contribution: z.string().min(1),
  clusters: z.array(ClusterSchema).min(1),
  /** titles of the papers the assignments refer to (paperId -> title) */
  paperTitles: z.record(z.string(), z.string()),
});
export type Perspective = z.infer<typeof PerspectiveSchema>;

/** scores: quality scores assigned to each candidate narrative */
export interface CandidateScore {
  coverage: number; // share of selected papers assigned exactly once
  coherence: number; // papers close to their cluster theme
  distinctiveness: number; // clusters separated from each other
  grounding: number; // contribution statement close to its themes
  total: number;
}
export interface ScoredPerspective {
  perspective: Perspective;
  score: CandidateScore;
}

/** locked_fields: narrative components kept during regeneration */
export const LockedFieldsSchema = z.object({
  contribution: z.boolean(),
  clusters: z.record(z.string(), z.object({ theme: z.boolean(), papers: z.boolean() })),
});
export type LockedFields = z.infer<typeof LockedFieldsSchema>;

/** paper_grouping: the researcher's own manual grouping of papers into themes */
export const PaperGroupSchema = z.object({
  id: z.string(),
  label: z.string(), // optional working label, may be ""
  paperIds: z.array(z.string()),
});
export type PaperGroup = z.infer<typeof PaperGroupSchema>;

/** rationale_strategy */
export const RATIONALE_STRATEGIES = {
  expert_quotation: "Expert quotation — open with a (clearly attributed, well-known) expert view that frames why this matters",
  historical_trend: "Historical trend — situate the contribution in how the field has evolved",
  problem_stakes: "Problem stakes — make the cost of the unsolved problem concrete",
  future_vision: "Future vision — describe the world the research enables",
  analogy: "Analogy — explain significance through an accessible analogy",
} as const;
export type RationaleStrategy = keyof typeof RATIONALE_STRATEGIES;
export const RationaleStrategySchema = z.enum(Object.keys(RATIONALE_STRATEGIES) as [RationaleStrategy, ...RationaleStrategy[]]);

/** slide: an editable presentation slide summarizing a narrative or rationale */
export const SlideSchema = z.object({
  id: z.string(),
  kind: z.enum(["topdown", "bottomup", "rationale"]),
  title: z.string(),
  framework: FrameworkSchema.optional(),
  contribution: z.string().optional(),
  clusters: z
    .array(z.object({ theme: z.string(), description: z.string(), papers: z.array(z.string()) }))
    .optional(),
  narration: z.string().optional(),
  illustrationSvg: z.string().optional(),
  createdAt: z.number(),
});
export type Slide = z.infer<typeof SlideSchema>;
