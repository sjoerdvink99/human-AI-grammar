// Typed representations of the System X design. Each type is named after a design identifier.

export type Figurine = "human" | "robot";

/** (layout: artifact spatial) — named regions and objects of the robot's environment. */
export interface LayoutItem {
  id: string;
  name: string;
  kind: "region" | "object";
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layout {
  width: number;
  height: number;
  items: LayoutItem[];
}

/** (projected_layout: artifact visual) — the layout rendered for the tabletop projector. */
export interface ProjectedLayout {
  dataUrl: string;
  width: number;
  height: number;
  /** id of the layout version it was rendered from */
  layoutHash: string;
}

/** (figurine_motions: artifact spatial)* — raw manipulation of a figurine by the demonstrator. */
export interface FigurineMotion {
  t: number;
  figurine: Figurine;
  x: number;
  y: number;
  theta: number;
}

/** (joystick_signals: artifact numeric) — controller input. */
export interface JoystickSignal {
  t: number;
  figurine: Figurine;
  button: "A" | "B" | null;
  pressed: boolean;
  stickX: number;
  stickY: number;
}

/** (utterances: artifact audio)* */
export interface Utterance {
  id: string;
  t: number;
  speaker: Figurine;
  /** object URL of the recorded audio, browser memory only */
  audioUrl?: string;
  /** set when recognition happened live or the user typed */
  liveText?: string;
  typed?: boolean;
}

/** (tracked_motions: artifact spatial)* — camera-tracked pose. */
export interface TrackedPose {
  t: number;
  figurine: Figurine;
  x: number;
  y: number;
  theta: number;
}

export const GESTURES = ["wave", "point", "beckon", "nod", "shake_head"] as const;
export type Gesture = (typeof GESTURES)[number];

/** (gesture_labels: label categorical)* */
export interface GestureLabel {
  t: number;
  figurine: Figurine;
  gesture: Gesture;
}

/** (transcripts: artifact language)* */
export interface Transcript {
  utteranceId: string;
  t: number;
  speaker: Figurine;
  text: string;
}

/** (speech_labels: label categorical)* */
export interface SpeechLabel {
  utteranceId: string;
  category: string; // one of project categories or "unknown"
  confidence: number;
  needsReview: boolean;
  source: "model" | "human";
  rationale?: string;
}

export interface SpeechCategory {
  name: string;
  description: string;
}

/** One row of (scene_recordings: artifact tabular). */
export interface SceneRow {
  t: number;
  actor: Figurine;
  event: "start" | "enter" | "approach" | "leave" | "gesture" | "speech";
  /** region name for enter, gesture name, or transcript */
  value: string;
  speechLabel?: string;
  utteranceId?: string;
  x: number;
  y: number;
  humanRegion: string | null;
  robotRegion: string | null;
  near: boolean;
}
export interface SceneRecording {
  id: string;
  name: string;
  createdAt: number;
  durationMs: number;
  rows: SceneRow[];
  version: number;
}

/** Everything a scene demonstration produced, kept alongside the recording. */
export interface SceneCapture {
  sceneId: string;
  figurineMotions: FigurineMotion[];
  joystickSignals: JoystickSignal[];
  trackedMotions: TrackedPose[];
  gestureLabels: GestureLabel[];
  utterances: Utterance[];
  transcripts: Transcript[];
  speechLabels: SpeechLabel[];
}

/** (execution_traces: artifact formal)* */
export type Trigger =
  | { kind: "start" }
  | { kind: "speech"; category: string }
  | { kind: "gesture"; gesture: Gesture }
  | { kind: "enter"; region: string }
  | { kind: "approach" }
  | { kind: "leave" };

export interface Conditions {
  humanRegion?: string | null;
  robotRegion?: string | null;
  near?: boolean;
}

export type Behavior =
  | { kind: "say"; text: string; category?: string }
  | { kind: "gesture"; gesture: Gesture }
  | { kind: "moveTo"; region: string }
  | { kind: "approach" }
  | { kind: "retreat" };

export interface TraceStep {
  trigger: Trigger;
  conditions: Conditions;
  behaviors: Behavior[];
}
export interface ExecutionTrace {
  sceneId: string;
  sceneName: string;
  steps: TraceStep[];
}

/** (interaction_program: artifact graph) */
export interface ProgramState {
  id: string;
  label: string;
}
export interface ProgramTransition {
  id: string;
  from: string;
  to: string;
  trigger: Trigger;
  conditions: Conditions;
  behaviors: Behavior[];
  support: string[]; // scene ids that demonstrated it
}
export interface ProgramInterrupt {
  id: string;
  trigger: Trigger;
  conditions: Conditions;
  behaviors: Behavior[];
  /** "resume" returns to the interrupted state; otherwise a state id */
  then: "resume" | string;
  support: string[];
}
export interface InteractionProgram {
  initial: string;
  states: ProgramState[];
  transitions: ProgramTransition[];
  interrupts: ProgramInterrupt[];
  synthesizedAt: number;
}

/** (compiled_program: artifact formal) */
export type Instruction =
  | { op: "SAY"; text: string }
  | { op: "GESTURE"; gesture: Gesture }
  | { op: "MOVE"; x: number; y: number; region: string }
  | { op: "APPROACH" }
  | { op: "RETREAT" };

export interface CompiledRule {
  match: string; // trigger key, e.g. "speech:greeting"
  guard: Conditions;
  code: Instruction[];
  next: string | "resume";
}
export interface CompiledProgram {
  entry: string;
  states: Record<string, CompiledRule[]>;
  interrupts: CompiledRule[];
  listing: string;
  compiledAt: number;
}

/** (robot_motions: artifact spatial) and (robot_utterances: artifact audio)* */
export interface RobotMotion {
  t: number;
  x: number;
  y: number;
  theta: number;
  gesture?: Gesture;
}
export interface RobotUtterance {
  t: number;
  text: string;
}

export interface Project {
  layout: Layout;
  projectedLayout: ProjectedLayout | null;
  categories: SpeechCategory[];
  scenes: SceneRecording[];
  captures: Record<string, Omit<SceneCapture, "utterances"> & { utterances: Omit<Utterance, "audioUrl">[] }>;
  traces: ExecutionTrace[];
  program: InteractionProgram | null;
  compiled: CompiledProgram | null;
}

export const DEFAULT_CATEGORIES: SpeechCategory[] = [
  { name: "greeting", description: "Hello, hi, good morning, welcome" },
  { name: "farewell", description: "Goodbye, see you, bye" },
  { name: "thanks", description: "Thank you, thanks, appreciate it" },
  { name: "affirm", description: "Yes, sure, okay, correct" },
  { name: "deny", description: "No, not really, nope" },
  { name: "question", description: "A general question asking for information" },
  { name: "request_help", description: "Asking the robot for help or assistance" },
  { name: "request_guide", description: "Asking the robot to lead or take them somewhere" },
  { name: "request_stop", description: "Telling the robot to stop, wait, or hold on" },
];

export const UNKNOWN = "unknown";

export function triggerKey(t: Trigger): string {
  switch (t.kind) {
    case "start":
      return "start";
    case "speech":
      return `speech:${t.category}`;
    case "gesture":
      return `gesture:${t.gesture}`;
    case "enter":
      return `enter:${t.region}`;
    case "approach":
      return "approach";
    case "leave":
      return "leave";
  }
}

export function behaviorKey(b: Behavior): string {
  switch (b.kind) {
    case "say":
      return `say(${JSON.stringify(b.text)})`;
    case "gesture":
      return `gesture(${b.gesture})`;
    case "moveTo":
      return `moveTo(${b.region})`;
    case "approach":
      return "approach(human)";
    case "retreat":
      return "retreat()";
  }
}
