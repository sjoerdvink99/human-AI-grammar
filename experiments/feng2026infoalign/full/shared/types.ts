// Representations from design.json. Names follow the design identifiers (without versions).

export const LINK_RELATIONS = ['sequence', 'cause', 'contrast', 'elaboration', 'parallel'] as const;
export type LinkRelation = (typeof LINK_RELATIONS)[number];

export const INSIGHT_LABELS = [
  'value',
  'trend',
  'comparison',
  'proportion',
  'rank',
  'distribution',
  'qualitative',
] as const;
/** insight_labels: the kind of data insight each unit expresses (label categorical). */
export type InsightLabel = (typeof INSIGHT_LABELS)[number];

/** story_pieces: the main parts of the story. */
export interface StoryPiece {
  id: string;
  title: string;
  summary: string;
}

/** story_links: narrative relations between the parts (artifact graph). */
export interface StoryLink {
  from: string;
  to: string;
  relation: LinkRelation;
}

/** story_units: short text units inside each part; label = insight_labels entry. */
export interface StoryUnit {
  id: string;
  pieceId: string;
  text: string;
  label: InsightLabel;
}

/** highlights: phrases to emphasize in the text (selection into story_units). */
export interface Highlight {
  unitId: string;
  phrase: string;
}

/** icon_keywords: keywords for the icons, one per story piece. */
export interface IconKeyword {
  pieceId: string;
  keyword: string;
}

export const CHART_TYPES = ['bar', 'line', 'pie', 'donut', 'pictograph', 'number'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

/** charts: charts for units with numbers. Stored as a spec, rendered as SVG. */
export interface ChartSpec {
  unitId: string;
  type: ChartType;
  title: string;
  unit: string;
  data: { label: string; value: number }[];
}

export interface Palette {
  background: string;
  primary: string;
  secondary: string;
  accent: string;
  text: string;
  muted: string;
}

export const FONTS = [
  'Inter',
  'Montserrat',
  'Poppins',
  'Space Grotesk',
  'Oswald',
  'Source Sans 3',
  'Merriweather',
  'Playfair Display',
  'Roboto Slab',
  'Lora',
] as const;
export type FontName = (typeof FONTS)[number];

/** style: colors and fonts. */
export interface Style {
  palette: Palette;
  titleFont: FontName;
  bodyFont: FontName;
  tone: string;
  rationale: string;
}

/** icons: generated SVG icons. */
export interface Icon {
  pieceId: string;
  keyword: string;
  svg: string;
}

export const LAYOUT_TYPES = ['list', 'timeline', 'grid', 'comparison', 'radial', 'flow'] as const;
export type LayoutType = (typeof LAYOUT_TYPES)[number];

/** layout_rankings: scores for the available layout types. */
export interface LayoutRanking {
  layout: LayoutType;
  score: number;
  reasons: string[];
}

export type BlueprintElementKind = 'title' | 'subtitle' | 'piece' | 'pieceTitle' | 'unit' | 'icon' | 'chart' | 'connector';

export interface BlueprintElement {
  kind: BlueprintElementKind;
  /** id of the piece / unit / chart it places; empty for title */
  ref: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** for connectors: end point */
  x2?: number;
  y2?: number;
}

/** layout_blueprints / layout_blueprint: candidate placements of all elements. */
export interface Blueprint {
  layout: LayoutType;
  width: number;
  height: number;
  score: number;
  elements: BlueprintElement[];
}

export type CanvasElementType = 'text' | 'rect' | 'icon' | 'chart' | 'line' | 'annotation';

/** infographic: one editable element on the canvas. */
export interface CanvasElement {
  id: string;
  type: CanvasElementType;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  /** highlighted phrases inside text */
  highlights?: string[];
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fill?: string;
  stroke?: string;
  highlightColor?: string;
  radius?: number;
  svg?: string;
  chart?: ChartSpec;
  x2?: number;
  y2?: number;
  strokeWidth?: number;
  arrow?: boolean;
  /** dashed line */
  dashed?: boolean;
}

export interface Infographic {
  width: number;
  height: number;
  background: string;
  /** palette used to render charts */
  palette: Palette;
  elements: CanvasElement[];
}
