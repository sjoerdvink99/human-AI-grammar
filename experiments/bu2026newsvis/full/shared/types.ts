// One type per representation in design.json (identifier without version).

/** Fixed attribute vocabulary for attribute_labels (label categorical). */
export const FINANCIAL_ATTRIBUTES = [
  'revenue',
  'net_income',
  'eps',
  'gross_margin',
  'operating_income',
  'operating_cash_flow',
  'guidance',
  'stock_price',
  'dividends',
  'debt',
  'rd_expense',
  'segment_performance',
  'headcount',
  'market_share',
  'non-financial',
] as const;
export type FinancialAttribute = (typeof FINANCIAL_ATTRIBUTES)[number];

/** financial_knowledge: a local collection of financial attribute definitions and examples */
export interface KnowledgeEntry {
  id: string;
  attribute: FinancialAttribute;
  name: string;
  definition: string;
  examples: string[];
  /** EDGAR us-gaap concept(s) used by tool_2 */
  concepts?: string[];
}

/** semantic_chunks: the news text split into event-related chunks */
export interface SemanticChunk {
  id: string;
  text: string;
  event: string;
}

/** knowledge_matches: knowledge entries retrieved for each chunk */
export interface KnowledgeMatch {
  chunkId: string;
  entries: { id: string; attribute: FinancialAttribute; name: string; score: number }[];
}

/** attribute_labels: the financial attribute each chunk is about */
export interface AttributeLabel {
  chunkId: string;
  attribute: FinancialAttribute;
}

/** narrative_sections: story sections, one per attribute */
export interface NarrativeSection {
  attribute: FinancialAttribute;
  text: string;
}

/** script: the titled, ordered story script with a caption per clip */
export interface ScriptClip {
  id: string;
  attribute: FinancialAttribute;
  heading: string;
  caption: string;
  narration: string;
}
export interface Script {
  title: string;
  company: string;
  ticker: string;
  clips: ScriptClip[];
}

/** image_settings: the journalist's illustration style choices */
export interface ImageSettings {
  style: 'flat illustration' | 'editorial collage' | 'isometric 3D' | 'line art' | 'watercolor';
  palette: string;
  mood: 'neutral' | 'optimistic' | 'cautious' | 'dramatic';
  aspect: '16:9' | '4:3' | '1:1';
  extra: string;
}

/** illustrations / illustration / replacement_illustration */
export interface Illustration {
  clipId: string;
  url: string;
  prompt: string;
  /** earlier versions kept so the journalist can revert */
  history: { url: string; prompt: string }[];
}

/** time_range: the period the financial data should cover */
export interface TimeRange {
  start: number;
  end: number;
}

/** chart_data / uploaded_table: rows and columns */
export type Cell = string | number | null;
export interface Table {
  columns: string[];
  rows: Record<string, Cell>[];
}

/** spec_check: whether the specification is valid */
export type SpecCheckStatus = 'valid' | 'repaired' | 'fallback' | 'invalid';
export interface SpecCheck {
  status: SpecCheckStatus;
  errors: string[];
}

/** chart_settings: the journalist's chart type and other chart choices */
export interface ChartSettings {
  chartType: 'auto' | 'bar' | 'line' | 'area' | 'point';
  color: string;
  title: string;
  showLabels: boolean;
}

/** animation_effects: the available animation effects */
export const ANIMATION_EFFECTS = ['highlight', 'fade-in', 'grow', 'pulse', 'zoom', 'underline', 'arrow'] as const;
export type AnimationEffect = (typeof ANIMATION_EFFECTS)[number];

/** animation_plans: per narration sentence: annotation text, target chart elements and effect */
export interface AnimationPlan {
  id: string;
  narration: string;
  annotation: string;
  target: { field: string; values: (string | number)[] };
  effect: AnimationEffect;
}

/** word_timings */
export interface WordTiming {
  word: string;
  start: number;
  end: number;
}
/** narration_segments + word_timings for one plan */
export interface NarrationSegment {
  planId: string;
  url: string | null;
  duration: number;
  words: WordTiming[];
}

export interface Bounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
