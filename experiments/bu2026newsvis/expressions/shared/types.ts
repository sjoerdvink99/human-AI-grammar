// Types named after the design's representation identifiers (version suffix dropped).

export interface KnowledgeEntry { id: string; term: string; text: string }

/** knowledge_matches: knowledge entries matched to one semantic chunk by tool_1 */
export interface KnowledgeMatch { chunkIndex: number; entries: { id: string; term: string; text: string; score: number }[] }

/** attribute_labels: fixed categorical set */
export const ATTRIBUTE_LABELS = ['background', 'event', 'trend', 'comparison', 'cause', 'outlook', 'risk'] as const;
export type AttributeLabel = (typeof ATTRIBUTE_LABELS)[number];

export interface ScriptSection {
  id: string;
  heading: string;
  narration: string;
  attribute: AttributeLabel;
  data_entities: string[];
  visual_cue: string;
}
/** script: artifact record */
export interface Script { title: string; sections: ScriptSection[] }

/** image_settings: instruction record */
export interface ImageSettings { style: string; palette: string; mood: string; aspect: '16:9' | '4:3' | '1:1' }

/** illustrations: artifact visual (SVG markup) */
export interface Illustration { id: string; sectionId: string; prompt: string; svg: string; version: number; history: { prompt: string; svg: string }[] }

/** time_range: instruction record */
export interface TimeRange { start: string; end: string } // YYYY-MM

export type Cell = string | number | null;
/** tabular representations: uploaded_table, chart_data */
export interface Table { columns: string[]; rows: Record<string, Cell>[]; source?: string }

/** spec_check: evaluation categorical */
export interface SpecCheck { verdict: 'valid' | 'invalid'; messages: string[] }

/** chart_settings: instruction record */
export interface ChartSettings { title: string; width: number; height: number; color: string; markType: '' | 'line' | 'bar' | 'area' | 'point' }

/** animation_effects: artifact categorical (fixed library) */
export const ANIMATION_EFFECTS = ['fade-in', 'highlight', 'grow', 'zoom', 'trace', 'annotate', 'pulse'] as const;
export type AnimationEffect = (typeof ANIMATION_EFFECTS)[number];
export const EFFECT_DESCRIPTIONS: Record<AnimationEffect, string> = {
  'fade-in': 'targeted marks fade in from invisible; use to introduce data',
  highlight: 'targeted marks keep full colour while all other marks are dimmed',
  grow: 'targeted marks grow from the baseline / scale up from zero',
  zoom: 'the view zooms in on the bounding box of the targeted marks',
  trace: 'line/path marks are drawn progressively from left to right',
  annotate: 'a callout with the annotation text points to the targeted marks',
  pulse: 'targeted marks pulse (scale up and down) to draw attention',
};

/** animation_plans: artifact record */
export interface AnimationPlan {
  id: string;
  sectionId: string;
  narration: string;
  effect: AnimationEffect;
  /** target marks: datum field + values; empty values = all marks */
  target: { field: string; values: (string | number)[] };
  annotation: string;
}

/** scenegraph: artifact graph */
export interface SceneNode { id: string; role: string; markType?: string; datum?: Record<string, unknown>; bounds?: Rect; children: SceneNode[] }

/** bound_animations: artifact record */
export interface BoundAnimation { plan: AnimationPlan; itemIds: string[]; bounds: Rect | null; points?: Rect[] }

/** narration_segments (audio) + word_timings (record) */
export interface NarrationSegment { planId: string; url: string | null; duration: number }
export interface WordTimings { planId: string; words: { word: string; start: number; end: number }[] }

export interface Rect { x: number; y: number; w: number; h: number }

/** saliency_maps / chart_saliency: grid of 0..1 values (rows x cols) */
export type SaliencyGrid = number[][];

/** narrative_layouts / annotation_layouts: artifact spatial */
export interface TextLayout { textBox: Rect; anchor: { x: number; y: number } | null }

export interface NarrativeClip { kind: 'narrative'; id: string; sectionId: string; svg: string; text: string; layout: TextLayout; duration: number }
export interface VisualizationClip {
  kind: 'visualization'; id: string; sectionId: string; planId: string; text: string; layout: TextLayout;
  duration: number; audioUrl: string | null; words: WordTimings['words'];
}
export type Clip = NarrativeClip | VisualizationClip;
