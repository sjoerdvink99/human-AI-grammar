// Application state: the shared representations of the design (r1, r2, r3, r5, r19, r20).
// Process-local representations (selections, candidates, evaluations) live in the panels.
import { useEffect, useReducer } from "react";
import { emptyBrief, type Assignment, type Brief, type BriefSuggestion, type Doc, type Label } from "../../shared/types.ts";

export type State = {
  brief: Brief; // r1
  suggestionRounds: BriefSuggestion[][]; // r2* per loop round (latest last)
  request: string; // r3
  docHistory: Doc[]; // r5 versions: r5_1, r5_2, ...
  docIndex: number; // current version (-1: no document yet)
  labels: Label[]; // r19 (r19_1 → r19_2 after human edits)
  assignments: Assignment[]; // r20
  assignedAtVersion: number; // doc version the assignments were computed on
};

export type Action =
  | { type: "setBriefField"; field: keyof Brief; value: string }
  | { type: "addSuggestionRound"; suggestions: BriefSuggestion[] }
  | { type: "setRequest"; value: string }
  | { type: "commitDoc"; doc: Doc } // every human modify of r5 creates a new version
  | { type: "gotoVersion"; index: number }
  | { type: "setThemes"; labels: Label[]; assignments: Assignment[] }
  | { type: "setLabels"; labels: Label[] }
  | { type: "reset" };

const initial: State = {
  brief: emptyBrief,
  suggestionRounds: [],
  request: "",
  docHistory: [],
  docIndex: -1,
  labels: [],
  assignments: [],
  assignedAtVersion: -1,
};

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "setBriefField":
      return { ...s, brief: { ...s.brief, [a.field]: a.value } };
    case "addSuggestionRound":
      return { ...s, suggestionRounds: [...s.suggestionRounds, a.suggestions] };
    case "setRequest":
      return { ...s, request: a.value };
    case "commitDoc": {
      const history = [...s.docHistory.slice(0, s.docIndex + 1), a.doc];
      return { ...s, docHistory: history, docIndex: history.length - 1 };
    }
    case "gotoVersion":
      return { ...s, docIndex: Math.max(0, Math.min(a.index, s.docHistory.length - 1)) };
    case "setThemes":
      return { ...s, labels: a.labels, assignments: a.assignments, assignedAtVersion: s.docIndex };
    case "setLabels": {
      const ids = new Set(a.labels.map((l) => l.id));
      return { ...s, labels: a.labels, assignments: s.assignments.filter((x) => ids.has(x.labelId)) };
    }
    case "reset":
      return initial;
  }
}

const KEY = "system-x-state-v1";

export function useAppState() {
  const [state, dispatch] = useReducer(reducer, initial, () => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? { ...initial, ...JSON.parse(raw) } : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);
  const doc = state.docIndex >= 0 ? state.docHistory[state.docIndex] : null;
  return { state, dispatch, doc };
}

/** Replace a span inside a paragraph (used after selection → candidate → modify). */
export function replaceSpan(doc: Doc, paragraphId: string, start: number, end: number, original: string, replacement: string): Doc {
  return {
    ...doc,
    paragraphs: doc.paragraphs.map((p) => {
      if (p.id !== paragraphId) return p;
      let s = start;
      let e = end;
      if (p.text.slice(s, e) !== original) {
        const found = p.text.indexOf(original);
        if (found < 0) return { ...p, text: p.text + " " + replacement }; // span vanished: append
        s = found;
        e = found + original.length;
      }
      return { ...p, text: p.text.slice(0, s) + replacement + p.text.slice(e) };
    }),
  };
}

export function replaceParagraph(doc: Doc, paragraphId: string, text: string): Doc {
  return { ...doc, paragraphs: doc.paragraphs.map((p) => (p.id === paragraphId ? { ...p, text } : p)) };
}
