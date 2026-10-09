import { useEffect, useState } from 'react';
import type {
  ContextVar,
  DirectCriteria,
  DirectResults,
  EvaluatorId,
  PairwiseCriteria,
  PairwiseResults,
} from '../shared/types.ts';

export function usePersistent<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, setValue] as const;
}

/** Process 1 workspace: direct_responses, direct_context, direct_criteria, direct_expected, direct_evaluator. */
export interface DirectWorkspace {
  responses: string[];
  context: ContextVar[];
  criteria: DirectCriteria;
  expected: (string | null)[];
  evaluator: EvaluatorId;
}
export interface DirectRound {
  id: number;
  at: string;
  inputs: DirectWorkspace;
  results: DirectResults;
}

/** Process 2 workspace. */
export interface PairwiseWorkspace {
  responses: string[];
  context: ContextVar[];
  criteria: PairwiseCriteria;
  expectedRanks: (number | null)[];
  evaluator: EvaluatorId;
}
export interface PairwiseRound {
  id: number;
  at: string;
  inputs: PairwiseWorkspace;
  results: PairwiseResults;
}

export const emptyDirect: DirectWorkspace = {
  responses: [''],
  context: [{ name: 'question', value: '' }],
  criteria: {
    name: '',
    description: '',
    options: [
      { name: 'Yes', description: '' },
      { name: 'No', description: '' },
    ],
  },
  expected: [null],
  evaluator: 'haiku',
};

export const emptyPairwise: PairwiseWorkspace = {
  responses: ['', ''],
  context: [{ name: 'question', value: '' }],
  criteria: { name: '', description: '' },
  expectedRanks: [null, null],
  evaluator: 'haiku',
};
