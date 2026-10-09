/**
 * Representations from design.json, named after their identifiers without version.
 */
import type { SpeechLabel } from '../shared/labels';
export type { SpeechLabel } from '../shared/labels';

export type Figurine = 'human' | 'robot';
export type Point = { x: number; y: number };

/** layout: artifact spatial — the tabletop and its named regions. */
export interface Region {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}
export interface Layout {
  width: number;
  height: number;
  regions: Region[];
  /** where the figurines stand at the start of every scene */
  start: Record<Figurine, Point>;
}

/** projected_layout: artifact visual — the image projected onto the table (PNG data URL). */
export type ProjectedLayout = string;

/** figurine_motions: artifact spatial* — raw samples while a figurine is moved. */
export interface FigurineSample {
  figurine: Figurine;
  t: number; // ms since scene start
  x: number;
  y: number;
  down: boolean; // figurine is being held
}

/** joystick_signals: artifact numeric — stick deflection samples in [-1, 1]. */
export interface JoystickSample {
  t: number;
  x: number;
  y: number; // +y = up
}

/** utterances: artifact audio* — push-to-talk clips. */
export interface Utterance {
  id: string;
  speaker: Figurine;
  tStart: number;
  tEnd: number;
  audioUrl?: string; // object URL; session only
  /** text heard by the speech recognizer while the clip was recorded */
  recognized?: string;
}

/** tracked_motions: artifact spatial* — movement segments recovered by the tracker. */
export interface TrackedMotion {
  id: string;
  figurine: Figurine;
  tStart: number;
  tEnd: number;
  from: string; // region name or 'floor'
  to: string;
  path: Point[];
}

export const GESTURES = ['nod', 'bow', 'point_left', 'point_right', 'wave'] as const;
export type Gesture = (typeof GESTURES)[number];

/** gesture_labels: label categorical* — robot gestures from the joystick. */
export interface GestureLabel {
  id: string;
  t: number;
  tEnd: number;
  gesture: Gesture;
}

/** transcripts: artifact language* */
export interface Transcript {
  utteranceId: string;
  speaker: Figurine;
  t: number;
  text: string;
}

/** speech_labels: label categorical* */
export interface SpeechLabelEntry {
  utteranceId: string;
  label: SpeechLabel;
}

/** scene_recordings: artifact tabular* — one table per demonstrated scene. */
export type RowKind = 'move' | 'gesture' | 'say';
export interface SceneRow {
  t: number;
  actor: Figurine;
  kind: RowKind;
  /** region name for move, gesture name for gesture, speech label for say */
  value: string;
  /** transcript text for say rows */
  text?: string;
  utteranceId?: string;
  path?: Point[];
}
export interface SceneRecording {
  id: string;
  name: string;
  createdAt: number;
  durationMs: number;
  rows: SceneRow[];
  transcripts: Transcript[];
  speechLabels: SpeechLabelEntry[];
  utterances: Utterance[];
}

/** undefined_utterances: selection language* — references into the recordings. */
export interface UndefinedUtterance {
  recordingId: string;
  utteranceId: string;
  speaker: Figurine;
  text: string;
}

/** execution_traces: artifact formal* */
export interface TraceEvent {
  actor: Figurine;
  action: RowKind;
  arg: string;
  /** examples carried for execution: transcripts for say, paths for move */
  text?: string;
  path?: Point[];
}
export interface ExecutionTrace {
  recordingId: string;
  name: string;
  events: TraceEvent[];
  source: string; // formal text form
}

/** interaction_program: artifact graph — a state machine. */
export interface ProgramEdge {
  id: string;
  from: string;
  to: string;
  event: TraceEvent;
  key: string; // actor.action(arg)
  support: number; // number of traces using this edge
  examples: string[]; // example transcripts for say events
}
export interface ProgramNode {
  id: string;
  initial: boolean;
  final: boolean;
}
export interface InteractionProgram {
  nodes: ProgramNode[];
  edges: ProgramEdge[];
  warnings: string[];
}

/** compiled_program: artifact formal */
export interface CompiledTransition {
  on?: string; // human event key the robot waits for
  do?: { action: 'move' | 'gesture' | 'say'; arg: string; text?: string; path?: Point[] };
  next: string;
}
export interface CompiledProgram {
  initial: string;
  states: Record<string, { final: boolean; kind: 'wait' | 'act' | 'end'; transitions: CompiledTransition[] }>;
  source: string;
}

/** robot_motions: artifact spatial; robot_utterances: artifact audio* */
export interface RobotUtterance {
  t: number;
  label: string;
  text: string;
}
