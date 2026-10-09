// Control-state inventory (the categorical medium of generated_states, inferred_states, …).
// The design speaks of "learned control states". Without a trained segmental model we use a
// fixed, numbered inventory; each state has a hint describing what it tends to express.

export type StateId = number;

export interface ControlState {
  id: StateId;
  hint: string;
  /** field of the record this state verbalises, if any */
  field?: string;
  color: string;
  /** example words, used by the beam-tree tool for candidate tokens */
  examples: string[];
}

export const STATES: ControlState[] = [
  { id: 0, hint: 'restaurant name', field: 'name', color: '#4e79a7', examples: [] },
  { id: 1, hint: 'type of venue (restaurant, pub, coffee shop)', field: 'eatType', color: '#f28e2b', examples: [] },
  { id: 2, hint: 'kind of food served', field: 'food', color: '#e15759', examples: [] },
  { id: 3, hint: 'price range', field: 'priceRange', color: '#76b7b2', examples: [] },
  { id: 4, hint: 'customer rating', field: 'customerRating', color: '#59a14f', examples: [] },
  { id: 5, hint: 'area (city centre / riverside)', field: 'area', color: '#edc948', examples: [] },
  { id: 6, hint: 'family friendliness', field: 'familyFriendly', color: '#b07aa1', examples: [] },
  { id: 7, hint: 'nearby landmark', field: 'near', color: '#ff9da7', examples: [] },
  { id: 8, hint: 'linking verb phrase ("is a", "serves", "is located")', color: '#9c755f', examples: ['is', 'serves', 'offers', 'has'] },
  { id: 9, hint: 'conjunction / list connector ("and", ",", "with")', color: '#bab0ac', examples: ['and', 'with', ','] },
  { id: 10, hint: 'pronoun or sentence restart ("It", "They")', color: '#86bcb6', examples: ['It', 'They', 'The'] },
  { id: 11, hint: 'sentence end punctuation', color: '#d4a6c8', examples: ['.'] },
];

export const STATE_IDS = STATES.map((s) => s.id);
export const stateById = (id: StateId) => STATES.find((s) => s.id === id);

export function stateLegend(): string {
  return STATES.map((s) => `${s.id}: ${s.hint}`).join('\n');
}
