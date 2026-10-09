// Typed representations from design.json. Names follow the design identifiers.

/** r1 — instruction language: the user's free-text request. */
export type Request = string;

/** r3 — instruction record: the structured sound specification. */
export interface SoundSpec {
  name: string;
  category: SoundCategory;
  note: string; // e.g. "C3"
  duration: number; // seconds the note is held
  brightness: number; // 0..1
  warmth: number; // 0..1
  attack: number; // 0 (instant) .. 1 (very slow)
  release: number; // 0 (short) .. 1 (very long)
  movement: number; // 0 (static) .. 1 (strongly modulated)
  noisiness: number; // 0 (pure tone) .. 1 (mostly noise)
  tags: string[];
  notes: string;
}

export const SOUND_CATEGORIES = ["pad", "bass", "lead", "pluck", "keys", "fx", "percussion"] as const;
export type SoundCategory = (typeof SOUND_CATEGORIES)[number];

export const SPEC_SCALES = ["brightness", "warmth", "attack", "release", "movement", "noisiness"] as const;
export type SpecScale = (typeof SPEC_SCALES)[number];

/** r4* — artifact language collection: short descriptive phrases of the target sound. */
export type Phrases = string[];

/** r2* / r5 / r7 — artifact formal: a patch in the SynthPatch DSL (see shared/patch.ts). */
export interface LibraryPreset {
  id: string;
  name: string;
  description: string;
  text: string;
}

/** r6 — instruction record: edits to apply to the matched patch. */
export interface PatchEdit {
  section: string;
  param: string;
  value: string | number;
  reason: string;
}

/** r10 — instruction categorical: style of the reference sound. */
export const REFERENCE_STYLES = ["faithful", "brighter", "darker", "punchier", "softer", "wilder"] as const;
export type ReferenceStyle = (typeof REFERENCE_STYLES)[number];

/** r8 / r9 / r11 — rendered media, served by the backend. */
export interface Rendering {
  hash: string;
  audioUrl: string;
  visualUrl: string;
  duration: number;
}

/** r13* — artifact record collection: suggested spec changes. */
export interface Suggestion {
  field: SpecScale;
  current: number;
  suggested: number;
  reason: string;
}

export interface AudioFeatures {
  peak: number;
  rms: number;
  attackTime: number;
  sustainRatio: number;
  tailTime: number;
  centroid: number;
  flatness: number;
  movement: number;
}

/** One round of the loop: the state at the end of process 1 / 2 / 3. */
export interface Round {
  id: number;
  process: 1 | 2 | 3;
  spec: SoundSpec; // r3
  phrases: Phrases; // r4*
  presetId: string; // r5 (reference into r2*)
  matchReason: string;
  edits: PatchEdit[]; // r6
  rejected: string[];
  patch: string; // r7
  rendering: Rendering; // r8 + r9
  createdAt: string;
}
