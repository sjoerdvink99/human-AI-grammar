// Application state. Each field is named after a design representation.
import { useSyncExternalStore } from 'react';
import type {
  CandidateDimension,
  Chart,
  ConceptGraph,
  GeneratorModel,
  ImageConceptGraph,
  ImageSet,
  LabelMap,
} from '../shared/types';

export type SlotStatus = 'pending' | 'done' | 'failed';

export interface AppState {
  /** r1 — prompt versions (r1_1, r1_2, …) */
  prompts: string[];
  /** r2 — number of images per set */
  imageCount: number;
  /** r3 — generator model */
  generatorModel: GeneratorModel;
  /** r4_1, r4_2 — image sets */
  sets: ImageSet[];
  /** generation progress per set: slot index → status */
  slots: Record<string, SlotStatus[]>;
  /** r5 — images sampled for concept extraction */
  sample: string[];
  /** r6 — per-image concept graphs */
  imageGraphs: ImageConceptGraph[];
  /** r8 — concept graph versions (last = current); r7 is transient */
  graphHistory: ConceptGraph[];
  /** r11 / r20 / r24 / r28 — labels by dimension → image */
  labels: LabelMap;
  /** r13 / r22 / r26 / r30 — charts */
  charts: Chart[];
  /** dimension the gallery shows labels for, and P6 analyses */
  focusDimensionId: string | null;
  /** r27 — images selected in the gallery (subset analysis) */
  subset: string[];
  /** P3 */
  questions: string[]; // r14
  question: string | null; // r15
  candidates: CandidateDimension[]; // r17 with r18 scores
  accepted: CandidateDimension[]; // r19
  hoverEvidence: string[]; // r16 of the hovered candidate
  /** P5 */
  promptVariants: string[]; // r23
  /** P8 */
  reportSelection: string[]; // r31: image ids and chart ids
  note: string; // r32
  expandedNote: string | null; // r33
  reportHtml: string | null; // r34
  /** running operations: key → status message */
  busy: Record<string, string>;
  errors: Record<string, string>;
  activeSet: string;
}

export const initialState: AppState = {
  prompts: [],
  imageCount: 8,
  generatorModel: 'haiku',
  sets: [],
  slots: {},
  sample: [],
  imageGraphs: [],
  graphHistory: [],
  labels: {},
  charts: [],
  focusDimensionId: null,
  subset: [],
  questions: [],
  question: null,
  candidates: [],
  accepted: [],
  hoverEvidence: [],
  promptVariants: [],
  reportSelection: [],
  note: '',
  expandedNote: null,
  reportHtml: null,
  busy: {},
  errors: {},
  activeSet: 'set1',
};

const STORAGE_KEY = 'system-x-session-v1';

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return initialState;
    const s = JSON.parse(raw) as AppState;
    // Operations do not survive reload; mark pending slots as failed so they can be retried.
    const slots: AppState['slots'] = {};
    for (const [k, v] of Object.entries(s.slots ?? {})) slots[k] = v.map((x) => (x === 'pending' ? 'failed' : x));
    return { ...initialState, ...s, slots, busy: {}, errors: {}, hoverEvidence: [] };
  } catch {
    return initialState;
  }
}

let state: AppState = typeof localStorage === 'undefined' ? initialState : load();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
  if (typeof localStorage !== 'undefined') {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, busy: {}, errors: {} }));
      } catch {
        /* quota — ignore */
      }
    }, 300);
  }
}

export function resetState() {
  setState({ ...initialState });
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(state),
  );
}

export const currentGraph = (s: AppState): ConceptGraph | null => s.graphHistory[s.graphHistory.length - 1] ?? null;
export const currentPrompt = (s: AppState): string => s.prompts[s.prompts.length - 1] ?? '';
export const allImages = (s: AppState) => s.sets.flatMap((set) => set.images);

export function setBusy(key: string, msg: string | null) {
  setState((s) => {
    const busy = { ...s.busy };
    if (msg === null) delete busy[key];
    else busy[key] = msg;
    return { busy };
  });
}

export function setError(key: string, msg: string | null) {
  setState((s) => {
    const errors = { ...s.errors };
    if (msg === null) delete errors[key];
    else errors[key] = msg;
    return { errors };
  });
}
