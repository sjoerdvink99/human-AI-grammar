// Typed application state, one type per design identifier (version suffix dropped).
// See PLAN.md for how each abstract identifier was concretised.

export interface Site {
  id: string;
  name: string;
  x: number; // terrain cell coordinates
  y: number;
}

/** r1: artifact spatial — the terrain heightfield plus named sites. */
export interface Terrain {
  width: number;
  height: number;
  elevation: Float32Array; // row-major, metres
  minElev: number;
  maxElev: number;
  cellSize: number; // metres per cell
  sites: Site[];
}

export type Colormap = 'terrain' | 'viridis' | 'grayscale' | 'bathymetry';
export const COLORMAPS: Colormap[] = ['terrain', 'viridis', 'grayscale', 'bathymetry'];

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** r2: artifact record — the view specification that is translated into r4. */
export interface ViewSpec {
  cx: number; // centre in terrain coords
  cy: number;
  zoom: number; // screen px per terrain cell (relative to fit)
  colormap: Colormap;
  hillshade: boolean;
  contours: boolean;
  showSites: boolean;
  exaggeration: number; // hillshade vertical exaggeration
  highlight: Highlight | null;
  focusSiteId: string | null;
  /** What produced this version (which process/operation). */
  origin: string;
}

export interface Highlight {
  bbox: Rect;
  mask?: Uint8Array; // optional per-cell mask (r7)
  label: string;
}

/** r3: instruction record — the settings form. */
export interface ViewSettingsInstruction {
  zoom: number;
  colormap: Colormap;
  hillshade: boolean;
  contours: boolean;
  showSites: boolean;
  exaggeration: number;
}

/** r5: selection spatial — brushed rectangle. */
export type BrushSelection = Rect;

/** r6: instruction spatial — a point the human indicates. */
export interface PointInstruction {
  x: number;
  y: number;
}

/** r7: selection spatial — landform region found from r6. */
export interface RegionSelection {
  kind: 'peak' | 'basin';
  bbox: Rect;
  mask: Uint8Array;
  cells: number;
  seedElev: number;
}

/** r9: instruction language — transcript. */
export type Transcript = string;

/** r10: selection record — parsed spoken command. */
export type CommandAction =
  | 'zoom-in'
  | 'zoom-out'
  | 'pan'
  | 'go-to-site'
  | 'go-to-highest'
  | 'go-to-lowest'
  | 'set-colormap'
  | 'toggle-layer'
  | 'reset';
export interface CommandSelection {
  action: CommandAction;
  target?: string;
  direction?: 'north' | 'south' | 'east' | 'west';
  on?: boolean;
  amount?: number;
}

/** r11: instruction spatial — pan/zoom gesture in terrain units. */
export interface NavigationGesture {
  dx: number;
  dy: number;
  zoomFactor: number;
  anchorX: number;
  anchorY: number;
}

/** r12: artifact numeric* — per-site reading. */
export interface Reading {
  siteId: string;
  value: number;
}

/** r13: selection record — chosen reading. */
export interface ReadingSelection {
  siteId: string;
  value: number;
  criterion: 'max' | 'min';
}

/** r14: artifact record* — view bookmarks. */
export interface Bookmark {
  id: string;
  name: string;
  cx: number;
  cy: number;
  zoom: number;
  score?: number;
  refined?: boolean;
}

/** r15: artifact record* — features of interest. */
export interface Feature {
  siteId: string;
  weight: number;
}

/** r16: artifact numeric* — per-bookmark score. */
export interface BookmarkScore {
  bookmarkId: string;
  score: number;
  covered: string[];
}

/** r17 / r18 / r19: selection record — a chosen bookmark. */
export interface BookmarkSelection {
  bookmarkId: string;
  reason: string;
}

/** r21: instruction record — bookmark query. */
export interface BookmarkQuery {
  text: string;
  mustContainSiteId: string;
  minZoom: number;
}

/** r24: artifact spatial — contour line segments. */
export interface ContourSet {
  levels: number[];
  segments: { level: number; x0: number; y0: number; x1: number; y1: number }[];
}

/** r27: instruction spatial — control point pairs. */
export interface ControlPoint {
  img: { x: number; y: number };
  terrain: { x: number; y: number };
}

/** r28: artifact record — affine registration image px → terrain coords. */
export interface Registration {
  // terrainX = a*u + b*v + c ; terrainY = d*u + e*v + f
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  opacity: number;
  residual: number;
}
