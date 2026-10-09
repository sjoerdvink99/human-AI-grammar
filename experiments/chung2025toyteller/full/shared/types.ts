// Representations from design.json, named after their identifiers without version.

export type CharId = 'A' | 'B';
export const CHAR_IDS: CharId[] = ['A', 'B'];
export const other = (c: CharId): CharId => (c === 'A' ? 'B' : 'A');

/** Frames per second for all recorded and generated motion. */
export const FPS = 10;

export interface Character {
  id: CharId;
  name: string;
  description: string;
  color: string;
}

/** setting: the story setting: characters and scene descriptions (instruction record). */
export interface Setting {
  title: string;
  scene: string;
  characters: Record<CharId, Character>;
}

/** portraits: generated portrait images for each character (artifact visual)*. */
export interface Portrait {
  character: CharId;
  dataUrl: string; // data:image/svg+xml;base64,...
}

export interface Point {
  x: number; // normalized 0..1 across stage width
  y: number; // normalized 0..1 across stage height
}

/** A track is one point per frame at FPS. */
export type Track = Point[];

/** user_motion: tracks for the symbols the user dragged (artifact spatial). */
export type UserMotion = Partial<Record<CharId, Track>>;

/** scene_motion / generated_motion / combined_motion: both characters' tracks. */
export interface SceneMotion {
  A: Track;
  B: Track;
}

/** A recorded story segment: scene_motion + motion_sentence aligned on the timeline. */
export interface Segment {
  id: string;
  motion: SceneMotion;
  sentence: string;
  /** Earlier versions of the sentence (motion_sentence_1, regenerated_sentence_1, ...). */
  sentenceHistory: string[];
  action?: number[];
  active?: CharId;
  source: 'motion-first' | 'text-first';
}

export interface Story {
  segments: Segment[];
}
