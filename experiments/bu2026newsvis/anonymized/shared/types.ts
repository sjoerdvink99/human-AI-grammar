// Typed representations of the design. Each type is named after the design identifier (without version).
import { z } from "zod";

/** r1: source documents (artifact language)* */
export type Document = { id: string; title: string; text: string };
/** r2: focus questions / topics (artifact language)* */
export type FocusQuestion = string;

/** r3: chunks of the documents (artifact language)* */
export const ChunkSchema = z.object({ id: z.string(), docId: z.string(), text: z.string().min(1) });
export type Chunk = z.infer<typeof ChunkSchema>;

/** r4: chunks relevant to the focus questions (artifact language)* */
export type RelevantChunk = { chunkId: string; text: string; score: number; question: string };

/** r5: narrative-role labels (label categorical)* */
export const NARRATIVE_ROLES = ["hook", "context", "data", "insight", "conclusion", "omit"] as const;
export type NarrativeRole = (typeof NARRATIVE_ROLES)[number];
export const ChunkLabelSchema = z.object({ chunkId: z.string(), role: z.enum(NARRATIVE_ROLES) });
export type ChunkLabel = z.infer<typeof ChunkLabelSchema>;

/** r6: composed section drafts (artifact language)* */
export const SectionDraftSchema = z.object({ role: z.enum(NARRATIVE_ROLES), text: z.string().min(1) });
export type SectionDraft = z.infer<typeof SectionDraftSchema>;

/** r7: story outline (artifact record) */
export const OutlineSectionSchema = z.object({
  id: z.string(),
  role: z.enum(NARRATIVE_ROLES),
  heading: z.string().min(1),
  text: z.string().min(1),
  dataNeed: z.string().default(""),
});
export const OutlineSchema = z.object({
  title: z.string().min(1),
  summary: z.string(),
  sections: z.array(OutlineSectionSchema).min(1),
});
export type OutlineSection = z.infer<typeof OutlineSectionSchema>;
export type Outline = z.infer<typeof OutlineSchema>;

/** r8: style spec (instruction record) */
export const StyleSpecSchema = z.object({
  audience: z.string(),
  tone: z.enum(["neutral", "dramatic", "playful", "formal"]),
  length: z.enum(["short", "medium", "long"]),
  visualStyle: z.enum(["flat", "line-art", "isometric", "paper-cut"]),
  palette: z.string(),
});
export type StyleSpec = z.infer<typeof StyleSpecSchema>;

/** r11 / r12 / r14: an SVG illustration with the prompt it came from */
export type Illustration = { id: string; sectionId: string; prompt: string; svg: string };
/** r14 variants kept per illustration (r12 + r13_2 → r14) */
export type ImageVariant = { id: string; baseId: string; prompt: string; svg: string };

/** r15: data request (instruction record) */
export const DataRequestSchema = z.object({
  question: z.string(),
  keywords: z.array(z.string()),
  columns: z.array(z.string()),
  maxRows: z.number().int().positive().max(500),
});
export type DataRequest = z.infer<typeof DataRequestSchema>;

/** r16 / r17: table (artifact tabular) */
export type Cell = string | number | null;
export type Table = { name: string; source: string; columns: string[]; rows: Record<string, Cell>[] };

/** r19: spec verdict (evaluation categorical) */
export type SpecVerdict = { verdict: "valid" | "invalid"; messages: string[] };

/** r21: chart overrides (instruction record) */
export type ChartConfig = {
  mark?: "bar" | "line" | "area" | "point" | "arc";
  x?: string;
  y?: string;
  color?: string;
  title?: string;
  sort?: "none" | "ascending" | "descending";
};

/** r22: animation types (artifact categorical)* */
export const ANIMATION_TYPES = ["highlight", "zoom", "dim", "annotate", "reveal"] as const;
export type AnimationType = (typeof ANIMATION_TYPES)[number];

/** r23: narration segment (artifact record)* */
export const SegmentSchema = z.object({
  text: z.string().min(1),
  animation: z.enum(ANIMATION_TYPES),
  target: z.object({ field: z.string(), values: z.array(z.union([z.string(), z.number()])) }),
  note: z.string().default(""),
});
export type Segment = z.infer<typeof SegmentSchema>;

export type Bounds = { x1: number; y1: number; x2: number; y2: number };
/** r24: chart scene graph (artifact graph) */
export type SceneNode = {
  id: string;
  parent: string | null;
  mark: string;
  role: string;
  datum: Record<string, unknown> | null;
  bounds: Bounds;
};
export type SceneGraph = { width: number; height: number; nodes: SceneNode[] };

/** r25: segment bound to chart elements (artifact record)* */
export type BoundSegment = Segment & { index: number; nodeIds: string[]; bounds: Bounds | null };
/** r26: audio clip (artifact audio)* */
export type AudioClip = { index: number; url: string };
/** r27: timing (artifact record)* */
export type Timing = { index: number; start: number; duration: number };
/** r28: animated chart (artifact visual) */
export type AnimatedChart = {
  svg: string;
  width: number;
  height: number;
  total: number;
  timeline: { index: number; start: number; duration: number; animation: AnimationType; text: string; note: string; bounds: Bounds | null; audioUrl: string }[];
};

/** r30 / r31 / r34 */
export type Box = { x: number; y: number; width: number; height: number };
export type Placement = { x: number; y: number; width: number; height: number; scale: number; viewBox: Box };

/** r32 / r35: composed frame (artifact visual) */
export type Frame = { id: string; kind: "illustration" | "chart"; sectionId?: string; svg: string; duration: number; audioUrl?: string; caption: string };
/** r36: final video (artifact visual) */
export type FinalVideo = { width: number; height: number; frames: Frame[]; total: number };

/** The whole project, persisted as one JSON document. Field names follow design identifiers. */
export type Project = {
  documents: Document[]; // r1
  questions: FocusQuestion[]; // r2
  chunks: Chunk[]; // r3
  relevant: RelevantChunk[]; // r4
  labels: ChunkLabel[]; // r5
  sectionDrafts: SectionDraft[]; // r6
  outlineVersions: Outline[]; // r7_1, r7_2, ...
  style: StyleSpec | null; // r8
  script: string; // r9
  imagePrompts: string[]; // r10
  illustrations: Illustration[]; // r11
  variants: ImageVariant[]; // r14
  dataRequest: DataRequest | null; // r15
  uploadedTable: Table | null; // r17
  tableVersions: Table[]; // r16_1, r16_2
  chartSpec: string; // r18
  specVerdict: SpecVerdict | null; // r19
  chartConfig: ChartConfig; // r21
  chartSvgVersions: string[]; // r20_1, r20_2
  animationTypes: AnimationType[]; // r22
  segmentVersions: Segment[][]; // r23_1, r23_2
  sceneGraph: SceneGraph | null; // r24
  boundSegments: BoundSegment[]; // r25
  audio: AudioClip[]; // r26
  timings: Timing[]; // r27
  animatedVersions: AnimatedChart[]; // r28_1, r28_2
  cutouts: string[]; // r29
  boxes: Box[]; // r30
  placements: Placement[]; // r31
  illustrationFrames: Frame[]; // r32
  chartForeground: string; // r33
  chartRegions: Placement[]; // r34
  chartFrames: Frame[]; // r35
  video: FinalVideo | null; // r36
};

export const emptyProject = (): Project => ({
  documents: [],
  questions: [],
  chunks: [],
  relevant: [],
  labels: [],
  sectionDrafts: [],
  outlineVersions: [],
  style: null,
  script: "",
  imagePrompts: [],
  illustrations: [],
  variants: [],
  dataRequest: null,
  uploadedTable: null,
  tableVersions: [],
  chartSpec: "",
  specVerdict: null,
  chartConfig: {},
  chartSvgVersions: [],
  animationTypes: [...ANIMATION_TYPES],
  segmentVersions: [],
  sceneGraph: null,
  boundSegments: [],
  audio: [],
  timings: [],
  animatedVersions: [],
  cutouts: [],
  boxes: [],
  placements: [],
  illustrationFrames: [],
  chartForeground: "",
  chartRegions: [],
  chartFrames: [],
  video: null,
});

export const last = <T,>(xs: T[]): T | undefined => xs[xs.length - 1];
