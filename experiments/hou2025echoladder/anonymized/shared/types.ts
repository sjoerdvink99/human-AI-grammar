// Typed state, named after the design identifiers (without version suffix).
// Units: centimetres, degrees. Room origin is the top-left corner; x right, y down.

export const CATEGORIES = [
  "seating",
  "tables",
  "storage",
  "beds",
  "lighting",
  "rugs",
  "plants",
  "decor",
] as const;
/** r20: selection categorical */
export type Category = (typeof CATEGORIES)[number];

/** One geometric primitive of an asset, in the asset's local frame (origin = footprint centre). */
export interface AssetPart {
  shape: "rect" | "ellipse";
  x: number; // centre x
  y: number; // centre y
  w: number;
  d: number;
  z: number; // bottom height
  h: number; // part height
  color: string;
  radius?: number; // corner radius for rects
}

/** r1 / r19: artifact spatial — a furniture asset. */
export interface Asset {
  id: string;
  category: Category;
  w: number; // footprint width (x)
  d: number; // footprint depth (y)
  h: number; // overall height
  parts: AssetPart[];
}

/** r3: label record — produced by model_1 extract from r1 + r2. */
export interface AssetLabel {
  assetId: string;
  name: string;
  category: Category;
  style: string;
  colors: string[];
  materials: string[];
  description: string;
  tags: string[];
}

/** A placed furniture instance inside the room. */
export interface SceneObject {
  id: string; // instance id, e.g. "o3"
  assetId: string;
  x: number; // centre
  y: number;
  rotation: number; // degrees, clockwise
  /** set for objects a proposal adds before an asset has been matched (drawn as a labelled box) */
  placeholder?: { w: number; d: number; label: string; category: Category };
  /** set when this object came from a proposal (preview/ghost rendering) */
  fromProposal?: boolean;
}

/** r4: artifact spatial — the room being designed. */
export interface Scene {
  width: number;
  depth: number;
  objects: SceneObject[];
  version: number;
}

/** r8: artifact record — one extracted object record. */
export interface ObjectRecord {
  id: string;
  name: string;
  category: Category;
  x: number;
  y: number;
  w: number;
  d: number;
  rotation: number;
  nearestWall: "north" | "south" | "east" | "west";
  wallDistance: number;
  neighbours: { id: string; distance: number }[];
}

/** An object a proposal adds; described in words until process 3 binds an asset (r14). */
export interface ProposalObject {
  ref: string; // e.g. "new1"
  description: string;
  category: Category;
  w: number;
  d: number;
  x: number;
  y: number;
  rotation: number;
}

export type ProposalOp =
  | ({ op: "add" } & ProposalObject)
  | { op: "move"; id: string; x: number; y: number; rotation: number }
  | { op: "remove"; id: string };

/** r9: artifact record — a generated proposal draft. */
export interface ProposalDraft {
  id: string; // "p1"
  title: string;
  rationale: string;
  ops: ProposalOp[];
}

/** r11: artifact record — a reviewed proposal ready to preview/refine/apply. */
export interface Proposal {
  id: string;
  title: string;
  caption: string;
  changes: string[];
  ops: ProposalOp[];
  version: number; // 1 = r11_1, 2 = r11_2 after refine, ...
  issuesFixed: string[];
}

/** r13: instruction record — a furniture search query. */
export interface AssetQuery {
  category: Category;
  style: string;
  colors: string[];
  materials: string[];
  keywords: string[];
  maxWidth: number;
  maxDepth: number;
}

/** r14 binding: which asset was matched for an added object. */
export interface AssetMatch {
  proposalId: string;
  ref: string;
  query?: AssetQuery;
  assetId?: string;
  reason?: string;
  status: "pending" | "querying" | "matching" | "done" | "error";
  error?: string;
}

export interface Session {
  scene: Scene;
  instruction: string; // r6
  drafts: ProposalDraft[]; // r9*
  proposals: Proposal[]; // r11*
  renders: Record<string, string>; // r10* proposalId -> png url
  sceneRender?: string; // r7 url
  matches: Record<string, AssetMatch>; // key `${proposalId}:${ref}`
  busy: null | { process: string; step: string };
  error?: string;
  log: { t: number; process: string; step: string; detail?: string }[];
}

export interface LibraryStatus {
  total: number;
  labelled: number;
  running: boolean;
  errors: number;
  labels: Record<string, AssetLabel>;
}
