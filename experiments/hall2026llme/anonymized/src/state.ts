import { useEffect, useState } from "react";
import type { AnalogyRecord, Candidate, Explainer, Kept, RecordVersion } from "./schema";

/** P3 working state: r8, r9, r10 rounds, r11, r12, r13. */
export interface Review {
  candidateId: string;
  current: string; // r8
  currentCritique: string; // r9
  versions: RecordVersion[]; // r10 rounds (last = current r10)
  rating: number | null; // r11 (for the latest round)
  instruction: string; // r12 (for the latest round)
  lastRefinePrompt: string | null; // r13 of the last round
  selectedIndex: number; // human select → r14
}

export interface AppState {
  concept: string; // r1
  audience: string; // r2
  overview: string | null; // r3
  overviewCritique: string; // r4
  overviewInstruction: string; // r5
  candidates: Candidate[]; // r6* + r7*
  review: Review | null;
  kept: Kept[]; // r15*
  explainer: Explainer | null; // r16
  poster: string | null; // r17 (SVG)
}

export const initialState: AppState = {
  concept: "",
  audience: "",
  overview: null,
  overviewCritique: "",
  overviewInstruction: "",
  candidates: [],
  review: null,
  kept: [],
  explainer: null,
  poster: null,
};

const KEY = "analogy-studio-v1";

export function usePersistentState() {
  const [state, setState] = useState<AppState>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? { ...initialState, ...JSON.parse(raw) } : initialState;
    } catch {
      return initialState;
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);
  return [state, setState] as const;
}

export const currentRecord = (r: Review): AnalogyRecord => r.versions[r.versions.length - 1].record;
