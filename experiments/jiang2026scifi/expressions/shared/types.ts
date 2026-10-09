// Types named after the design's representation identifiers (version suffix dropped).

// ---- canvas (artifact graph) ----
export type BlockKind = 'plot' | 'character' | 'setting';
export const BLOCK_KINDS: BlockKind[] = ['plot', 'character', 'setting'];

export interface StoryBlock {
  id: string;
  kind: BlockKind;
  title: string;
  text: string;
  x: number;
  y: number;
}

/** A directed link. plot→plot links define story order; other links associate blocks. */
export interface StoryLink {
  id: string;
  source: string;
  target: string;
}

export interface Canvas {
  blocks: StoryBlock[];
  links: StoryLink[];
}

// ---- trope_database (artifact tabular) ----
export interface Trope {
  id: string;
  name: string;
  category: string;
  description: string;
  example: string;
}

/** seed_trope / additive_trope (artifact record) */
export interface MatchedTrope {
  trope: Trope;
  score: number; // similarity to the matched text (0..1); 0 when chosen randomly
  reason: string; // how the tool matched it
}

// ---- combination_settings (instruction record) ----
export type AdditiveStrategy = 'similar' | 'contrasting' | 'random';
export interface CombinationSettings {
  context: string; // the story content the inspirations should serve (prefilled from target block)
  seedTropeId: string | null; // null = match automatically from context
  additiveTropeId: string | null; // null = choose with additiveStrategy
  additiveStrategy: AdditiveStrategy;
  count: number; // 1..5
  guidance: string;
}

// ---- transformation_settings (instruction record) ----
export type TransformIntensity = 'subtle' | 'moderate' | 'radical';
export interface TransformationSettings {
  context: string;
  seedTropeId: string | null;
  intensity: TransformIntensity;
  count: number;
  guidance: string;
}

// ---- trope_attributes (artifact record) ----
export interface TropeAttributes {
  tropeName: string;
  characterRoles: string[];
  setting: string;
  conflict: string;
  keyElements: string[];
  tone: string;
}
export interface TropeAttributesPair {
  seed: TropeAttributes;
  additive: TropeAttributes;
}

// ---- combination_inspirations (artifact record)* ----
export interface CombinationInspiration {
  title: string;
  premise: string;
  howTheyCombine: string;
  blockText: string;
}

// ---- implicit_constraints (artifact language)* / constraint_changes (artifact language)* ----
export type ImplicitConstraint = string;
export type ConstraintChange = string;

// ---- transformation_inspirations (artifact record)* ----
export interface TransformationInspiration {
  title: string;
  changedConstraint: string;
  premise: string;
  blockText: string;
}

// ---- storyline_settings (instruction record) ----
export type StorylineDirection = 'continue' | 'bridge' | 'alternative';
export interface StorylineSettings {
  direction: StorylineDirection;
  count: number; // candidates per round
  beats: number; // beats per candidate
  guidance: string;
  minScore: number; // threshold used by the tool execute check
  maxRounds: number;
}

// ---- consistency_frame (artifact record) ----
export interface FrameBlock {
  title: string;
  kind: BlockKind;
  text: string;
}
export interface ConsistencyFrame {
  target: FrameBlock;
  preceding: FrameBlock[]; // plot blocks before the target, in story order
  following: FrameBlock[]; // plot blocks after the target, in story order
  characters: FrameBlock[];
  settings: FrameBlock[];
}

// ---- storyline_candidates (artifact record)* ----
export interface StorylineCandidate {
  title: string;
  summary: string;
  beats: string[];
}

// ---- consistency_assessment (evaluation record) ----
export interface CandidateAssessment {
  candidateIndex: number;
  consistent: boolean;
  score: number; // 1..5
  issues: string[];
}
export interface ConsistencyAssessment {
  assessments: CandidateAssessment[];
}
