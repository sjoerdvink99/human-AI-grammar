import { useEffect, useState } from 'react';
import type { Constraint, DatasetSpec, Table, Variant } from './engine/types';

export const DEFAULT_SPEC: DatasetSpec = {
  name: 'customers',
  rowCount: 400,
  seed: 42,
  columns: [
    { name: 'age', type: 'numeric', min: 18, max: 80 },
    { name: 'income', type: 'numeric', min: 10, max: 150 },
    { name: 'spend', type: 'numeric', min: 0, max: 100 },
    { name: 'segment', type: 'categorical', categories: ['basic', 'plus', 'premium'] },
  ],
  plot: { x: 'income', y: 'spend', color: 'segment' },
};

export const DEFAULT_CONSTRAINTS: Constraint[] = [
  { id: 'c_income', source: 'user', kind: 'distribution', column: 'income', shape: 'skewed', mean: 55, sd: 22 },
  { id: 'c_corr', source: 'user', kind: 'correlation', a: 'income', b: 'spend', r: 0.6 },
  { id: 'c_seg', source: 'user', kind: 'categorical', column: 'segment', weights: { basic: 3, plus: 2, premium: 1 } },
];

/** One round of the P1/P2 loop: the constraints applied and the dataset they produced. */
export interface Round {
  constraints: Constraint[];
  table: Table;
  spec: DatasetSpec;
}

/** One version of the working dataset r7 together with the constraint list r2 at that time (for undo). */
export interface WorkingVersion {
  table: Table;
  constraints: Constraint[];
  note: string;
}

function load<T>(key: string, fallback: T): T {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Application state, one field per design identifier. */
export function useAppState() {
  // r1
  const [spec, setSpec] = useState<DatasetSpec>(() => load('sx.spec', DEFAULT_SPEC));
  // r2* — the shared, committed constraint list
  const [constraints, setConstraints] = useState<Constraint[]>(() => load('sx.constraints', DEFAULT_CONSTRAINTS));
  // r3 rounds (P1, P2 loop) — last entry is the current r3
  const [rounds, setRounds] = useState<Round[]>([]);
  // r5*
  const [variants, setVariants] = useState<Variant[] | null>(null);
  // r7 versions — last entry is current
  const [working, setWorking] = useState<WorkingVersion[]>([]);
  // r12
  const [reference, setReference] = useState<{ table: Table; label: string } | null>(null);

  useEffect(() => localStorage.setItem('sx.spec', JSON.stringify(spec)), [spec]);
  useEffect(() => localStorage.setItem('sx.constraints', JSON.stringify(constraints)), [constraints]);

  return {
    spec,
    setSpec,
    constraints,
    setConstraints,
    rounds,
    setRounds,
    variants,
    setVariants,
    working,
    setWorking,
    reference,
    setReference,
  };
}

export type AppState = ReturnType<typeof useAppState>;
