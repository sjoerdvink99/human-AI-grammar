// Types for every representation in design.json. Identifiers are kept in comments
// so each piece of state can be traced back to the design.
// Coordinates: centimetres, origin at the room's north-west corner, x grows east, y grows south.

export const CATEGORIES = [
  "sofa",
  "seating",
  "table",
  "bed",
  "desk",
  "storage",
  "media",
  "lighting",
  "rug",
  "plant",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** r3 — one item of the catalog footprint collection (artifact spatial)*. */
export interface AssetFootprint {
  assetId: string;
  width: number; // along x when rotation = 0
  depth: number; // along y when rotation = 0
  shape: "rect" | "round";
  color: string;
}

/** r4 — one item of the catalog metadata collection (artifact record)*. */
export interface AssetRecord {
  assetId: string;
  name: string;
  category: Category;
  styles: string[];
  tags: string[];
  price: number;
}

export type Wall = "north" | "south" | "east" | "west";

/** Element of the room shell. In manual mode these are r17 (artifact spatial)*. */
export interface Opening {
  id: string;
  kind: "door" | "window";
  wall: Wall;
  offset: number; // distance from the wall's start (west end for north/south, north end for east/west)
  width: number;
}

/** r5 — room specification (instruction record). */
export interface RoomSpec {
  width: number;
  depth: number;
  roomType: string;
  style: string;
  budget: number;
  walkway: number; // minimum clear walkway in cm
  openings: Opening[];
}

/** r7 — a concrete candidate piece in the pool (artifact spatial), not yet placed. */
export interface Candidate {
  candidateId: string;
  assetId: string;
  name: string;
  category: Category;
  width: number;
  depth: number;
  shape: "rect" | "round";
  color: string;
}

/** r8 (include: selection categorical) + r9 (score: evaluation numeric) per candidate. */
export interface CandidateChoice {
  candidateId: string;
  include: boolean;
  score: number; // 0..1
  reason: string;
}

/** r10 — feasibility table (evaluation tabular). */
export interface FeasibilityTable {
  columns: string[];
  rows: (string | number)[][];
  totalCoverage: number; // fraction of floor area
  verdict: "comfortable" | "tight" | "overcrowded";
  issues: string[];
}

export type Rotation = 0 | 90 | 180 | 270;

/** r12 — one entry of the layout plan (artifact record). */
export interface Placement {
  candidateId: string;
  x: number; // centre
  y: number; // centre
  rotation: Rotation;
  rationale: string;
}
export interface LayoutPlan {
  placements: Placement[];
  summary: string;
}

/** r13 / r19 — a placed piece of furniture (artifact spatial). */
export interface PlacedItem {
  id: string;
  assetId: string;
  name: string;
  category: Category;
  x: number; // centre
  y: number; // centre
  width: number; // unrotated
  depth: number; // unrotated
  rotation: Rotation;
  shape: "rect" | "round";
  color: string;
}

/** r14 / r16 — the composed scene (artifact spatial). */
export interface Scene {
  room: { width: number; depth: number };
  openings: Opening[];
  items: PlacedItem[];
}

/** r21 — a keep-clear zone drawn by the user (artifact spatial). */
export interface Zone {
  id: string;
  x: number; // top-left
  y: number;
  width: number;
  height: number;
}

export interface Rect {
  x: number; // top-left
  y: number;
  width: number;
  height: number;
}

/** Element of r22 — the conflict overlay (evaluation visual) is rendered from these. */
export interface Conflict {
  kind: "overlap" | "zone" | "door" | "bounds";
  itemId: string;
  otherId?: string;
  area: Rect;
  message: string;
}
