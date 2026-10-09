// Typed representations, named after the design identifiers (r1 … r25).

/** r1 — (artifact categorical)*: codebook of annotation categories */
export interface EventCategory {
  id: string;
  name: string;
  color: string;
}

/** r2 — (label record)*: a timeline annotation */
export interface LabelRecord {
  id: string;
  time: number; // seconds from session start
  category: string; // EventCategory.id
  note: string;
}

/** r3 — (artifact record)*: an episode specified from two labels */
export interface EpisodeRecord {
  id: string;
  name: string;
  startLabelId: string;
  endLabelId: string;
  start: number;
  end: number;
  notes: string;
}

/** r4 — (artifact audio)*: one aligned recording per participant */
export interface AudioTrack {
  participant: string;
  file: string; // file name under data/session/audio
  duration: number;
  sampleRate: number;
  transcriptFile?: string; // optional sidecar transcript
}

/** r5 — (artifact tabular): audio features per window */
export interface AudioFeatureRow {
  t: number; // window start (s)
  participant: string;
  rms: number; // 0..1
  speaking: boolean;
}

/** r6 — (artifact tabular): position log */
export interface PositionRow {
  time: number;
  participant: string;
  x: number; // metres
  y: number; // metres
}

/** r7 — (artifact tabular): movement per window */
export interface MovementRow {
  t: number;
  participant: string;
  speed: number; // m/s
}

/** r9 — (artifact visual): floor plan image plus its extent in metres */
export interface FloorPlan {
  file: string;
  widthM: number;
  heightM: number;
}

/** r11 — (artifact tabular): proximity / conversation edges */
export interface ProximityEdge {
  a: string;
  b: string;
  closeSeconds: number;
  talkWhileCloseSeconds: number;
}

/** r13 — (artifact language)*: transcribed utterance */
export interface Utterance {
  id: string;
  participant: string;
  start: number;
  end: number;
  text: string;
}

/** r14 — (label categorical)*: fixed set of dialogue acts */
export const DIALOGUE_ACTS = [
  'question',
  'instruction',
  'information',
  'acknowledgement',
  'social',
  'other',
] as const;
export type DialogueAct = (typeof DIALOGUE_ACTS)[number];

export interface UtteranceLabel {
  utteranceId: string;
  act: DialogueAct;
  fallback?: boolean; // true if the model output was invalid and coerced to "other"
}

/** r15 — (artifact tabular): dialogue-act counts */
export interface ActCountRow {
  participant: string;
  act: DialogueAct;
  count: number;
  seconds: number;
}

/** r18 — (selection record): a time window chosen in the coordinated views */
export interface TimeSelection {
  start: number;
  end: number;
  source: 'brush' | 'label' | 'episode';
}

/** r20 / r22 — (selection record)*: items picked for comparison */
export interface CompareSelection {
  kind: 'participant';
  id: string;
}

/** r24 — (selection record): a moment picked in the detail view (r19) */
export interface MomentSelection {
  time: number;
  utteranceId?: string;
}

/** Persisted session state */
export interface SessionState {
  categories: EventCategory[]; // r1
  labels: LabelRecord[]; // r2
  episodes: EpisodeRecord[]; // r3
  audio: AudioTrack[]; // r4
  audioFeatures: AudioFeatureRow[]; // r5
  positions: PositionRow[]; // r6
  floorPlan: FloorPlan | null; // r9
  video: string | null; // r17
  utterances: Utterance[]; // r13
  utteranceLabels: UtteranceLabel[]; // r14
  transcriptionProvider?: string;
}

export const emptyState = (): SessionState => ({
  categories: [
    { id: 'phase', name: 'Phase change', color: '#6366f1' },
    { id: 'critical', name: 'Critical event', color: '#dc2626' },
    { id: 'handover', name: 'Handover', color: '#0891b2' },
    { id: 'issue', name: 'Coordination issue', color: '#d97706' },
  ],
  labels: [],
  episodes: [],
  audio: [],
  audioFeatures: [],
  positions: [],
  floorPlan: null,
  video: null,
  utterances: [],
  utteranceLabels: [],
});
