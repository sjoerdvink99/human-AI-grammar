// Typed application state, named after the design's identifiers (without version suffix).

/** medium `visual`: every image in the app is an SVG document string */
export type Svg = string;

export const TILE_SIZE = 512;
export const WORLD_W = 1600;
export const WORLD_H = 900;

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** sketch / regions / asset_border are captured as brush strokes */
export interface Stroke { points: Point[]; width: number; color: string }

/** region_masks, asset_border mask, blend_mask: binary mask as a union of rectangles */
export interface Mask { width: number; height: number; cell: number; rects: Rect[] }

/** region_descriptions (description) + regions (painted strokes) */
export interface RegionSpec { id: string; description: string; color: string; strokes: Stroke[] }

/** composite_canvas: where an asset sits on a tile */
export interface Placement { assetId: string; x: number; y: number; w: number; h: number }

export type GenKind =
  | 'text'          // P1 Generate Tile from Text
  | 'sketch'        // P2 Generate Tile from Sketch
  | 'sketch-refine' // P3 Refine Tile with Sketch
  | 'regions'       // P4 Refine Tile with Painted Regions
  | 'branch'        // P6 Branch from Generation History
  | 'asset'         // P7 Create Reusable Visual Asset
  | 'asset-blend';  // P8 Blend Reusable Asset into Tile

/** the inputs recorded in a history node (snapshot of the editor at request time) */
export interface GenInputs {
  kind: GenKind;
  /** scene_prompt / sketch_prompt / asset_prompt / asset_blend_prompt */
  prompt: string;
  /** scene_prompt kept alongside a step-specific prompt (asset-blend) */
  scenePrompt?: string;
  /** scene_prompt_1 of the node a branch was made from (P6) */
  previousPrompt?: string;
  baseImage?: Svg;
  sketch?: Stroke[];
  regions?: RegionSpec[];
  placement?: Placement;
  border?: Stroke[];
}

export interface Candidate {
  id: string;
  status: 'pending' | 'ok' | 'error';
  svg?: Svg;
  error?: string;
}

/** a node of history (graph): one generation request and its candidates */
export interface HistoryNode {
  id: string;
  parentId: string | null;
  createdAt: number;
  inputs: GenInputs;
  candidates: Candidate[];
  chosenId?: string;
}

export interface Tile {
  id: string;
  name: string;
  /** scene_prompt */
  scenePrompt: string;
  /** tile_image (current version) */
  image?: Svg;
  /** history: a tree stored as a parent-linked node list */
  history: HistoryNode[];
  /** history_node: the selected node in the Tree View; new generations branch from it */
  selectedNodeId?: string;
}

/** asset: a chosen reusable visual asset */
export interface Asset { id: string; name: string; prompt: string; svg: Svg; tileId: string; nodeId: string }

/** one round of world blending (world_image versions are kept for comparison) */
export interface WorldRound {
  id: string;
  createdAt: number;
  layout: Record<string, Rect>;
  blendPrompt: string;
  tileImages: Record<string, Svg>;
  mask: Mask;
  status: 'pending' | 'ok' | 'error';
  image?: Svg;
  error?: string;
}

export interface World {
  /** tile_layout (current, editable) */
  layout: Record<string, Rect>;
  /** blend_prompt */
  blendPrompt: string;
  rounds: WorldRound[];
  selectedRoundId?: string;
}

export interface Project {
  tiles: Tile[];
  assets: Asset[];
  world: World;
  selectedTileId?: string;
}

// ---- API payloads (one per model operation) ----

export interface TileSummary { name: string; scenePrompt: string; rect: Rect; svg: Svg }

export type ModelOp =
  | { op: 'generate-tile'; scenePrompt: string }
  | { op: 'generate-from-sketch'; sketchPrompt: string; sketchSvg: Svg }
  | { op: 'modify-with-sketch'; tileSvg: Svg; scenePrompt: string; sketchSvg: Svg }
  | { op: 'modify-regions'; tileSvg: Svg; scenePrompt: string; regions: { description: string; mask: Mask }[] }
  | { op: 'modify-branch'; tileSvg: Svg; scenePrompt: string; previousPrompt: string }
  | { op: 'generate-asset'; assetPrompt: string }
  | { op: 'blend-asset'; tileSvg: Svg; assetSvg: Svg; placement: Rect; border: Mask; blendPrompt: string; scenePrompt: string }
  | { op: 'compose-world'; tiles: TileSummary[]; blendMask: Mask; blendPrompt: string };

export type ModelRequestBody = ModelOp & { variation: number; of: number };
export interface ModelResponse { svg: Svg; kind: 'image' | 'fragment' }
