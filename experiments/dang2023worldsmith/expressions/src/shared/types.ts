// Representations from design.json. Names follow the design identifiers without versions.

/** Size of a tile in SVG user units (tiles use viewBox 0 0 TILE TILE). */
export const TILE = 512;

/** A visual artifact: a sanitized, self-contained SVG document string. */
export type Svg = string;

/** One version of a tile (tile_image_1 → tile_image_2/3/4 are versions of the same tile). */
export interface TileVersion {
  svg: Svg;
  /** scene_prompt in effect for this version */
  prompt: string;
  /** which operation produced it */
  source: 'generate' | 'sketch' | 'sketch-modify' | 'region-modify' | 'alternative' | 'asset-blend';
  note?: string;
  createdAt: number;
}

/** tile_image: an artifact visual, with its version history kept for compare/revert. */
export interface Tile {
  id: string;
  name: string;
  versions: TileVersion[];
  current: number; // index into versions
}

/** asset: an isolated object (transparent background) to place on tiles. */
export interface Asset {
  id: string;
  prompt: string;
  svg: Svg;
  createdAt: number;
}

/** A free-hand stroke of sketch_1 / sketch_2, in tile coordinates (0..512). */
export interface Stroke {
  color: string;
  width: number;
  points: [number, number][];
}

export interface Rect { x: number; y: number; w: number; h: number }

/** region_descriptions + regions: each description is paired with the region selected for it. */
export interface RegionSpec {
  description: string;
  rect: Rect | null; // tile coordinates (0..512); null until the human selects it
}

/** A spatial selection translated to a mask: rectangles in target SVG units, plus a renderable mask SVG. */
export interface Mask {
  width: number;
  height: number;
  rects: (Rect & { label?: string })[];
  /** Black background / white masked area, for display and for model context. */
  svg: Svg;
}

/** history: a graph of prompt nodes and generated image/asset nodes. */
export type HistoryNodeKind = 'prompt' | 'image' | 'asset-prompt' | 'asset';
export interface HistoryNode {
  id: string;
  kind: HistoryNodeKind;
  prompt: string;
  svg?: Svg;
  parentId: string | null;
  createdAt: number;
}
export interface HistoryGraph {
  nodes: HistoryNode[];
}

/** asset placement on composite_canvas (tile coordinates). */
export interface Placement { assetId: string; x: number; y: number; size: number }

/** tile_layout: tiles placed on a grid of TILE-sized cells. */
export interface LayoutCell { tileId: string; col: number; row: number }

/** world_image versions (world_image_1, world_image_2, …), kept for comparison. */
export interface WorldVersion {
  svg: Svg;
  layout: LayoutCell[];
  blendPrompt: string;
  createdAt: number;
}

export interface Project {
  tiles: Tile[];
  assets: Asset[];
  history: HistoryGraph;
  currentTileId: string | null;
  layout: LayoutCell[];
  blendPrompt: string;
  worlds: WorldVersion[];
}

export const emptyProject = (): Project => ({
  tiles: [],
  assets: [],
  history: { nodes: [] },
  currentTileId: null,
  layout: [],
  blendPrompt: '',
  worlds: [],
});

/** Names of the model operations (one prompt each, see server/prompts.ts). */
export type ModelOp =
  | 'generateTile'
  | 'generateFromSketch'
  | 'modifyWithSketch'
  | 'modifyRegions'
  | 'modifyAlternative'
  | 'generateAsset'
  | 'blendAsset'
  | 'composeWorld';

export interface OpRequest {
  op: ModelOp;
  variant: number; // which candidate (0..n-1), used to diversify outputs
  input: Record<string, unknown>;
}

export interface OpResponse {
  svg: Svg;
}
