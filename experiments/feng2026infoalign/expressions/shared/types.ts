// Representations from design.json. Names follow the design identifiers without version suffix.

/** (story_pieces: artifact language)* */
export interface StoryPiece {
  id: string;
  title: string;
  text: string;
}

/** (story_links: artifact graph) — edges between story piece ids */
export interface StoryLink {
  from: string;
  to: string;
  relation: string;
}
export interface StoryLinks {
  edges: StoryLink[];
}

/** (story_units: artifact language)* */
export interface StoryUnit {
  id: string;
  pieceId: string;
  text: string;
}

/** (insight_labels: label categorical)* */
export const INSIGHT_TYPES = [
  'value',
  'proportion',
  'comparison',
  'trend',
  'rank',
  'distribution',
  'other',
] as const;
export type InsightType = (typeof INSIGHT_TYPES)[number];
export interface InsightLabel {
  unitId: string;
  label: InsightType;
}

/** (highlights: selection language)* — a span inside a story unit */
export interface Highlight {
  unitId: string;
  text: string;
}

/** (icon_keywords: instruction language)* */
export interface IconKeyword {
  unitId: string;
  keyword: string;
}

/** (charts: artifact visual)* — a spec rendered to SVG by our chart renderer */
export const CHART_TYPES = ['bar', 'pie', 'line', 'number', 'pictogram'] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export interface ChartDatum {
  label: string;
  value: number;
}
export interface ChartSpec {
  unitId: string;
  type: ChartType;
  title: string;
  data: ChartDatum[];
  valueSuffix: string;
}

/** (style: artifact record) */
export const FONT_CHOICES = [
  'Inter, Helvetica, Arial, sans-serif',
  'Georgia, "Times New Roman", serif',
  '"Trebuchet MS", Verdana, sans-serif',
  '"Courier New", Courier, monospace',
  'Futura, "Century Gothic", sans-serif',
] as const;
export const ICON_STYLES = ['flat', 'outline', 'duotone'] as const;
export type IconStyle = (typeof ICON_STYLES)[number];
export interface Style {
  name: string;
  title: string;
  palette: string[]; // exactly 5 hex colours
  background: string;
  textColor: string;
  fontFamily: string;
  titleFont: string;
  iconStyle: IconStyle;
  cornerRadius: number;
}

/** (icons: artifact visual)* */
export interface Icon {
  unitId: string;
  keyword: string;
  svg: string; // sanitized inner SVG markup, viewBox 0 0 64 64
}

/** (layout_rankings: evaluation record) */
export interface LayoutRanking {
  templateId: string;
  templateName: string;
  score: number;
  reasons: string[];
}

/** (layout_blueprints: artifact spatial)* / (layout_blueprint: artifact spatial) */
export type RegionKind = 'title' | 'piece' | 'unit' | 'connector';
export interface Region {
  id: string;
  kind: RegionKind;
  unitId?: string;
  pieceId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** for connectors: endpoints */
  x2?: number;
  y2?: number;
}
export interface Blueprint {
  templateId: string;
  templateName: string;
  width: number;
  height: number;
  regions: Region[];
}

/** (infographic: artifact visual) — editable element list rendered as SVG */
export type InfographicElement =
  | { id: string; type: 'rect'; x: number; y: number; w: number; h: number; fill: string; rx: number; stroke?: string }
  | {
      id: string;
      type: 'text';
      x: number;
      y: number;
      w: number;
      text: string;
      fontSize: number;
      fontFamily: string;
      fill: string;
      weight: number;
      anchor: 'start' | 'middle';
    }
  | { id: string; type: 'icon'; x: number; y: number; size: number; svg: string; color: string }
  | { id: string; type: 'chart'; x: number; y: number; w: number; h: number; spec: ChartSpec; palette: string[]; textColor: string; fontFamily: string }
  | { id: string; type: 'line'; x: number; y: number; x2: number; y2: number; stroke: string; width: number };

export interface Infographic {
  width: number;
  height: number;
  background: string;
  elements: InfographicElement[];
}
