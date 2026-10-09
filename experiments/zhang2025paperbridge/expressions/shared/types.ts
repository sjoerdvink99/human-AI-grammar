// Types named after the design's identifiers (version suffix dropped).

/** papers_1: artifact record (one item of the collection) */
export interface Paper {
  id: string;
  title: string;
  authors: string;
  venue: string;
  year: number | null;
  citations: number;
  url?: string;
  abstract?: string;
}

/** paper_topics: label record — topics attached to papers */
export interface PaperTopics {
  topics: string[];
  assignments: Record<string, string[]>; // paperId -> topic names
}

/** framework_1 / framework_2: instruction categorical */
export const FRAMEWORKS = {
  "problem-driven": "Problem-driven: one big problem, each line of work attacks part of it",
  "thematic-pillars": "Thematic pillars: two to four complementary research thrusts",
  "chronological-arc": "Chronological arc: how the agenda evolved and where it goes next",
  "methods-to-impact": "Methods to impact: a core methodology carried into application domains",
  "vision-first": "Vision-first: a bold long-term vision that the papers are steps toward",
} as const;
export type Framework = keyof typeof FRAMEWORKS;
export const isFramework = (x: unknown): x is Framework =>
  typeof x === "string" && Object.prototype.hasOwnProperty.call(FRAMEWORKS, x);

export interface Theme {
  name: string;
  description: string;
  paperIds: string[];
}

/** topdown_perspective / bottomup_perspective / candidate_perspectives: artifact record */
export interface Perspective {
  title: string;
  oneLiner: string;
  narrative: string;
  themes: Theme[];
  futureDirections: string[];
}
export const PERSPECTIVE_FIELDS = ["title", "oneLiner", "narrative", "themes", "futureDirections"] as const;
export type PerspectiveField = (typeof PERSPECTIVE_FIELDS)[number];

/** locked_fields_1 / locked_fields_2: instruction record */
export type LockedFields = Record<PerspectiveField, boolean>;

/** paper_grouping_1: label record */
export interface PaperGrouping {
  groups: { name: string; paperIds: string[] }[];
}

/** slide_request_1 / slide_request_2: instruction categorical */
export const SLIDE_KINDS = {
  overview: "Overview — title, one-liner and the big picture",
  themes: "Themes — the research thrusts and their papers",
  future: "Future — where the agenda goes next",
} as const;
export type SlideKind = keyof typeof SLIDE_KINDS;
export const isSlideKind = (x: unknown): x is SlideKind =>
  typeof x === "string" && Object.prototype.hasOwnProperty.call(SLIDE_KINDS, x);

/** rationale_strategy_1: instruction categorical */
export const RATIONALE_STRATEGIES = {
  chronological: "Chronological — how one group of work led to the next",
  methodological: "Methodological — the shared methods that connect the groups",
  "problem-solution": "Problem → solution — each group answers a limitation of another",
  convergence: "Convergence — independent threads that meet in one agenda",
} as const;
export type RationaleStrategy = keyof typeof RATIONALE_STRATEGIES;
export const isRationaleStrategy = (x: unknown): x is RationaleStrategy =>
  typeof x === "string" && Object.prototype.hasOwnProperty.call(RATIONALE_STRATEGIES, x);

/** slide_1 / slide_2 / slide_3: artifact visual */
export interface Slide {
  id: string;
  source: "slide_1" | "slide_2" | "slide_3";
  label: string;
  svg: string;
  createdAt: number;
}
