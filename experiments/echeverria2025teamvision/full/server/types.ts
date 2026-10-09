// Shared types. Names follow the design's representation identifiers (without version).

/** tag_options: predefined simulation phases and actions available for tagging */
export interface TagOption {
  id: string;
  label: string;
  kind: 'phase' | 'action';
}

/** event_tags: time-stamped tags the educator applies during the simulation */
export interface EventTag {
  id: string;
  optionId: string;
  label: string;
  kind: 'phase' | 'action';
  /** seconds since simulation start */
  t: number;
  createdAt: string;
  /** 'educator' for live tags; 'demo-seed' for example tags written by the demo generator */
  source?: 'educator' | 'demo-seed';
}

/** observation_notes: the educator's explanatory notes attached to tagged actions */
export interface ObservationNote {
  id: string;
  tagId: string;
  text: string;
  createdAt: string;
}

export interface Student {
  id: string;
  name: string;
  role: string;
  color: string;
}

/** position_data row: tracked position (metres) and body orientation (degrees, 0 = +x, counter-clockwise, y up) */
export interface PositionRow {
  t: number;
  student: string;
  x: number;
  y: number;
  orientation: number;
}

/** speech_activity row: interval when a team member is speaking */
export interface SpeechSegment {
  student: string;
  start: number;
  end: number;
}

export interface Zone {
  id: string;
  label: string;
  /** task zones drive priority_behaviours */
  task?: 'primary' | 'secondary';
  x: number;
  y: number;
  w: number;
  h: number;
}

/** ward_layout: a floor plan of the simulated ward */
export interface WardLayout {
  width: number;
  height: number;
  zones: Zone[];
  /** optional uploaded floor-plan image served from /files */
  image?: string;
}

/** The six communication behaviour codes model_2 assigns. */
export const SPEECH_CODES = [
  'information_sharing',
  'task_allocation',
  'questioning',
  'acknowledgement',
  'escalation',
  'patient_communication',
] as const;
export type SpeechCode = (typeof SPEECH_CODES)[number];

export const SPEECH_CODE_LABELS: Record<SpeechCode, string> = {
  information_sharing: 'Information sharing',
  task_allocation: 'Task allocation',
  questioning: 'Questioning',
  acknowledgement: 'Acknowledgement',
  escalation: 'Escalation',
  patient_communication: 'Patient communication',
};

/** transcripts item: one utterance, with its speech_codes label attached */
export interface Utterance {
  id: string;
  student: string;
  start: number;
  end: number;
  text: string;
  code?: SpeechCode | null;
}

export interface PriorityRow {
  task: 'primary' | 'secondary';
  mode: 'individual' | 'together';
  seconds: number;
}

export interface InteractionRow {
  from: string;
  to: string;
  seconds: number;
}

export interface CooccurrenceRow {
  a: SpeechCode;
  b: SpeechCode;
  count: number;
}

/** ward_map: composed positions + speech presence, sampled for drawing */
export interface WardMapPoint {
  student: string;
  x: number;
  y: number;
  speaking: boolean;
}

/** interval: the phase, timeframe or tagged action the educator selects */
export interface Interval {
  kind: 'phase' | 'timeframe' | 'action' | 'whole';
  start: number;
  end: number;
  label: string;
  tagId?: string;
}

export interface VideoExcerpt {
  start: number;
  end: number;
}

export interface Analytics {
  interval: Interval;
  priorityBehaviours: PriorityRow[];
  intervalSeconds: number;
  wardMap: WardMapPoint[];
  speakingInteractions: InteractionRow[];
  speakingSeconds: Record<string, number>;
  codeCounts: Record<SpeechCode, number>;
  codeCooccurrences: CooccurrenceRow[];
  utterances: Utterance[];
  videoExcerpt: VideoExcerpt | null;
}

export type VizKey = 'priority_chart' | 'ward_map' | 'sociogram' | 'communication_network';

export const VIZ_TITLES: Record<VizKey, string> = {
  priority_chart: 'Task prioritisation',
  ward_map: 'Ward map: positions & speech',
  sociogram: 'Speech sociogram',
  communication_network: 'Communication network',
};

/** What the projector shows (projected_overview / projected_filtered_views / projected_video). */
export type ShareState =
  | { kind: 'none' }
  | { kind: 'visualisations'; scope: 'overview' | 'filtered'; interval: Interval; viz: VizKey[]; at: string }
  | { kind: 'video'; interval: Interval; excerpt: VideoExcerpt; at: string };

export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped';

export interface ProcessingState {
  vad: StepStatus;
  asr: StepStatus;
  coding: StepStatus;
  message?: string;
  asrProvider?: string;
  codingProgress?: { done: number; total: number };
  invalidCodes?: number;
}

export interface Session {
  id: string;
  name: string;
  createdAt: string;
  demo: boolean;
  students: Student[];
  tagOptions: TagOption[];
  eventTags: EventTag[];
  observationNotes: ObservationNote[];
  layout: WardLayout;
  /** simulation duration in seconds (known after data upload) */
  duration: number | null;
  /** live clock start, ISO */
  startedAt: string | null;
  stoppedAt: string | null;
  hasVideo: boolean;
  hasPositions: boolean;
  audioStudents: string[];
  processing: ProcessingState;
}
