// Application state, named after the design's representations. Persisted to localStorage.
import { useEffect, useState } from 'react';
import type { GenRequest, Run, Seed, Variant } from '../shared/types.ts';

export interface Round {
  round: number;
  seed: Seed; // r1 used for this round
  request: GenRequest; // r2 used for this round
  raw: string[]; // r3_1 (P1) / model output (P6)
  dropped: number;
  process: 'P1' | 'P6';
}

export interface VariantVersion {
  label: string; // e.g. "r3_2 · round 1 normalized", "r3_3 · edit"
  variants: Variant[];
}

export interface AppState {
  seed: Seed; // r1
  genRequest: GenRequest; // r2
  rounds: Round[];
  versions: VariantVersion[]; // r3 history; last = current
  runs: Run[]; // r12
  composedRuns: Run[]; // r29
}

export const DEFAULT_SEED = `function slugify(title) {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}`;

export const initialState: AppState = {
  seed: { code: DEFAULT_SEED, origin: 'user' },
  genRequest: {
    instruction: 'Explore different ways to handle accents, punctuation and repeated separators.',
    count: 6,
    examples: [['Hello, World!'], ['  Crème Brûlée  & Café '], ['already-a-slug'], ['C++ / C# -- 2024']],
  },
  rounds: [],
  versions: [],
  runs: [],
  composedRuns: [],
};

const KEY = 'system-x-state-v1';

export function usePersistentState(): [AppState, React.Dispatch<React.SetStateAction<AppState>>] {
  const [state, setState] = useState<AppState>(() => {
    try {
      const s = localStorage.getItem(KEY);
      return s ? { ...initialState, ...JSON.parse(s) } : initialState;
    } catch {
      return initialState;
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);
  return [state, setState];
}

export const currentVariants = (s: AppState): Variant[] => s.versions.at(-1)?.variants ?? [];
