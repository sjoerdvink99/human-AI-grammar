// Types named after the design's representation identifiers (without version suffix).

/** story_script (artifact record): which characters appear together in each scene over time. */
export interface StoryScript {
  title: string;
  characters: Character[];
  scenes: Scene[];
}
export interface Character {
  id: string;
  name: string;
}
export interface Scene {
  id: string;
  /** integer time step; scenes sharing a time step happen concurrently */
  time: number;
  location?: string;
  characters: string[];
}

/** layout_constraint / refinement_constraint (instruction record). */
export type LayoutConstraint =
  | { type: 'order'; above: string; below: string; t0: number; t1: number }
  | { type: 'bend'; character: string; t: number; y: number }
  | { type: 'straighten'; character: string; t0: number; t1: number }
  | { type: 'space'; character: string; t0: number; t1: number; gap: number };

/** layout_action (instruction record): an agent-predicted high-level editing action. */
export type LayoutAction = LayoutConstraint & { rationale?: string };

/** A region (selection spatial) in layout coordinates. */
export interface Region {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Point {
  x: number;
  y: number;
}
/** sketched_path (instruction spatial). */
export type SketchedPath = Point[];

/** A sketch reshape applied by the designer (region + path). */
export interface SketchReshape {
  region: Region;
  path: SketchedPath;
  characters: string[];
}

export type GestureMode = 'reorder' | 'bend' | 'straighten' | 'space';

/** edit_gesture / refinement (instruction spatial): a direct-manipulation drag on the canvas. */
export interface EditGesture {
  mode: GestureMode;
  /** the character line grabbed (reorder, bend, straighten) or the line just above the pressed gap (space) */
  character: string;
  /** time index where the drag started */
  t: number;
  /** time index where the drag ended */
  toT: number;
  fromY: number;
  toY: number;
}

export interface LayoutMetrics {
  crossings: number;
  wiggles: number;
  wiggleDistance: number;
  height: number;
}

/** A storyline layout (artifact visual): geometry rendered as SVG. */
export interface Layout {
  id: string;
  label: string;
  /** constraints that produced this layout */
  constraints: LayoutConstraint[];
  /** sketch reshapes applied on top of the optimized geometry */
  reshapes: SketchReshape[];
  /** number of time steps */
  T: number;
  /** per time index: groups (scene or idle singleton) of ordered character ids, top to bottom */
  groups: string[][][];
  /** per character: y per time index, null when not alive */
  y: Record<string, (number | null)[]>;
  /** per time index: scene id per group (null for idle) */
  groupScenes: (string | null)[][];
  metrics: LayoutMetrics;
}

export interface LineStyle {
  color?: string;
  width?: number;
  dash?: 'solid' | 'dashed' | 'dotted';
  hidden?: boolean;
}
export interface Relationship {
  id: string;
  kind: 'twine' | 'band';
  a: string;
  b: string;
  t0: number;
  t1: number;
  color: string;
}
export interface IconMark {
  id: string;
  x: number;
  y: number;
  icon: string;
  size: number;
}
export interface ImageMark {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  href: string;
}
export interface TextMark {
  id: string;
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
}
/** The manual enhancements that turn refined_layout into final_storyline. */
export interface StyleLayer {
  lineStyles: Record<string, LineStyle>;
  relationships: Relationship[];
  icons: IconMark[];
  images: ImageMark[];
  texts: TextMark[];
  background: string;
  showSceneBoxes: boolean;
}
