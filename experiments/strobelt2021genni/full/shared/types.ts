import type { StateId } from './states.ts';
import type { Row } from './dataset.ts';

/** A phrase of generated text with the control state behind it. */
export interface Segment {
  text: string;
  state: StateId;
}

/** One model_1 output: text + per-segment states, plus validation results. */
export interface Generation {
  input: Row;
  segments: Segment[];
  /** collapsed state sequence */
  states: StateId[];
  /** does the state sequence satisfy the constraint graph it was generated under? */
  valid: boolean;
  /** problems found by validation (constraint violation, schema issues) */
  issues: string[];
  attempts: number;
}

/** beam_path: an alternative branch the user picks in the beam tree. */
export interface BeamPath {
  prefix: Segment[];
  state: StateId;
  token: string;
}

export interface Example {
  id: string;
  input: Row;
  text: string;
  states: StateId[]; // per word
  source: 'manual' | 'alternative';
}

export const words = (text: string) => text.match(/[\w£'’-]+|[^\s\w]/g) ?? [];
