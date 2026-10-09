// Application state. Each field is named after a design identifier (version dropped);
// version histories are kept where a later step compares or reverts them.
import { useEffect, useReducer } from 'react';
import type {
  Attributes,
  Concept,
  ConceptType,
  CopyFormat,
  Idea,
  IdeaScore,
  IdeaVector,
  Layout,
  Selection,
  Source,
  SourceLabels,
  VisualStyle,
} from '../shared/types.ts';

export interface Versioned<T> {
  versions: { value: T; origin: 'model' | 'human' | 'model-refine'; at: number }[];
  current: number; // index into versions
}

export interface VisualSlot {
  style?: VisualStyle; // r15
  illustration?: string; // r16
  composed?: string; // r17
}

export interface AppState {
  query: string; // r1
  brief: string; // r2
  sources: Source[]; // r3*
  labels: SourceLabels; // r4 (current version)
  modelLabels: SourceLabels; // r4_1 as assigned by model_1 (to show which were edited)
  checked: string[]; // in-progress human select
  selections: Selection[]; // r5*
  conceptType: ConceptType; // r6
  ideas: Idea[]; // r7*
  ideaVectors: IdeaVector[]; // r8*
  ideaScores: IdeaScore[]; // r9*
  shortlist: string[]; // r10* (idea ids)
  idea: Versioned<Idea> | null; // r11 with history
  attributes: Attributes; // r13
  concept: Versioned<Concept> | null; // r14 with history
  ideaVisual: VisualSlot; // r15_1 / r16_1 / r17_1
  conceptVisual: VisualSlot; // r15_2 / r16_2 / r17_2
  copyFormat?: CopyFormat; // r18
  copy?: string; // r19
  layout?: Layout; // r20
  copyVisual?: string; // r17_3
  boardSelection: string[]; // r21* (visual slot ids)
  boardTitle: string;
  board?: string; // r22
}

export const initialState: AppState = {
  query: '',
  brief: '',
  sources: [],
  labels: {},
  modelLabels: {},
  checked: [],
  selections: [],
  conceptType: 'campaign',
  ideas: [],
  ideaVectors: [],
  ideaScores: [],
  shortlist: [],
  idea: null,
  attributes: { audience: '', tone: '', keyMessage: '', mustInclude: '' },
  concept: null,
  ideaVisual: {},
  conceptVisual: {},
  boardSelection: [],
  boardTitle: '',
};

export type Action = { type: 'patch'; patch: Partial<AppState> } | { type: 'reset' };

function reducer(state: AppState, action: Action): AppState {
  if (action.type === 'reset') return initialState;
  return { ...state, ...action.patch };
}

const KEY = 'concept-studio-state-v1';

export function useAppState() {
  const [state, dispatch] = useReducer(reducer, initialState, (init) => {
    try {
      const saved = localStorage.getItem(KEY);
      return saved ? { ...init, ...JSON.parse(saved) } : init;
    } catch {
      return init;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* quota exceeded: keep working in memory */
    }
  }, [state]);
  const patch = (p: Partial<AppState>) => dispatch({ type: 'patch', patch: p });
  return { state, patch, reset: () => dispatch({ type: 'reset' }) };
}

export function currentOf<T>(v: Versioned<T> | null): T | null {
  return v ? v.versions[v.current].value : null;
}

export function pushVersion<T>(v: Versioned<T> | null, value: T, origin: 'model' | 'human' | 'model-refine'): Versioned<T> {
  const versions = v ? [...v.versions, { value, origin, at: Date.now() }] : [{ value, origin, at: Date.now() }];
  return { versions, current: versions.length - 1 };
}
