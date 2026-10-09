// Typed application state. Each type is named after the design identifier it implements.

export type Point = [number, number];

/** r1 (artifact spatial): the floor plan the tour is authored on. Rooms must be convex polygons. */
export interface Room { id: string; name: string; polygon: Point[] }
export interface Door { id: string; x: number; y: number; rooms: [string, string] }
export interface FloorPlan { name: string; width: number; height: number; rooms: Room[]; doors: Door[] }

/** r2 (artifact visual): the rendered plan image (SVG markup). */
export type PlanImage = string;

/** r3 (artifact spatial)*: points the author places on the plan. */
export interface Anchor { id: string; x: number; y: number }

/** r4 (artifact numeric): trigger radius in plan units. */
export type Radius = number;

/** r5 (artifact audio)*: one recording per anchor. */
export interface Clip {
  id: string;
  anchorId: string;
  file: string; // stored file name under data/audio
  mime: string;
  durationSec?: number;
  /** transcript captured by the browser's speech recognizer during recording, used by tool_3 as a fallback */
  liveTranscript?: string;
  /** where liveTranscript came from: browser speech recognition, or the text a TTS clip was synthesised from */
  liveSource?: 'speech-recognition' | 'tts-script';
}

/** r6 (artifact spatial)*: trigger zone = circle(anchor, radius) clipped to its room. */
export interface Zone { id: string; anchorId: string; center: Point; radius: number; polygon: Point[]; area: number }

/** r7 (label categorical)*: room a zone belongs to. Values: room names of r1 plus OUTSIDE. */
export const OUTSIDE = 'Outside';
export interface ZoneRoomLabel { zoneId: string; room: string }

/** r8 (artifact language)*: transcript of a clip. */
export interface Transcript { clipId: string; zoneId: string; text: string; source: 'whisper' | 'browser' | 'tts-script' | 'none' }

/** r9 (label categorical)*: content category for a zone's clip. */
export const CATEGORIES = ['welcome', 'exhibit', 'directions', 'safety', 'ambient'] as const;
export type Category = (typeof CATEGORIES)[number];
export interface ContentLabel {
  zoneId: string;
  category: Category;
  confidence: number; // 0..1
  rationale: string;
  by: 'model' | 'human';
}

/** r10 (artifact tabular)*: one table per room. */
export interface TableRow {
  zoneId: string; x: number; y: number; radius: number; room: string;
  clipId: string; transcript: string; category: Category; confidence: number;
}
export interface RoomTable { room: string; columns: (keyof TableRow)[]; rows: TableRow[] }

/** r11 (selection language)*: flagged span inside a transcript. */
export interface SpanSelection { zoneId: string; start: number; end: number; text: string; reason: string }

/** r12 (artifact formal)*: compiled trigger rules, one rule set per room table. */
export interface RuleSet { room: string; source: string }

/** r13 (artifact graph): tour graph. */
export interface GraphNode { id: string; zoneId: string; clipId: string; room: string; category: Category; x: number; y: number; radius: number; order: number }
export interface GraphEdge { from: string; to: string; kind: 'next' | 'same-room' }
export interface TourGraph { nodes: GraphNode[]; edges: GraphEdge[] }

/** r14 (artifact formal): runnable tour script. */
export type Instruction =
  | { op: 'MOVE'; x: number; y: number }
  | { op: 'PLAY'; clipId: string; zoneId: string; sx: number; sy: number; radius: number };
export interface Program { source: string; instructions: Instruction[] }

/** r15 (artifact spatial): simulated listener trajectory. */
export interface TrajectoryPoint { t: number; x: number; y: number }
export type Trajectory = TrajectoryPoint[];

/** r16 (artifact audio)*: spatialised audio rendered during execution (client only). */
export interface RenderedAudio { clipId: string; zoneId: string; startT: number; pan: number; gain: number; url: string }

/** Persisted project state. Versioned identifiers keep both versions. */
export interface Project {
  r1?: FloorPlan;
  r2?: PlanImage;
  r3: Anchor[];
  r4: Radius;
  r5: Clip[];
  r6?: Zone[];
  r7?: ZoneRoomLabel[];
  r8?: Transcript[];
  r9_1?: ContentLabel[];
  r10_1?: RoomTable[];
  r11?: SpanSelection[];
  r9_2?: ContentLabel[];
  r10_2?: RoomTable[];
  r12?: RuleSet[];
  r13?: TourGraph;
  r14?: Program;
}

export const emptyProject = (): Project => ({ r3: [], r4: 60, r5: [] });
