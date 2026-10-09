// Application state. Each field is named after a design identifier (without version).
import { createContext, useContext, useEffect, useReducer, type Dispatch, type ReactNode } from "react";
import type {
  Framework, LockedFields, Paper, PaperGroup, PaperTopics, Perspective, RationaleStrategy, ScoredPerspective, Slide,
} from "../../shared/types.ts";

/** A perspective with its version history (loop rounds of processes 3 / 5 stay available for revert). */
export interface Versioned {
  current: Perspective;
  history: { label: string; perspective: Perspective; at: number }[];
}

export interface AppState {
  scholarUrl: string;
  intent: string;
  papers: Paper[];
  paperTopics: PaperTopics | null;
  selectedPaperIds: string[];
  framework: Framework;
  sparks: ScoredPerspective[];
  sparksMeta: { candidateCount: number; embeddingMethod: string; axes: string[] } | null;
  topdownPerspective: Versioned | null;
  topdownLocked: LockedFields;
  paperGrouping: PaperGroup[];
  bottomupPerspective: Versioned | null;
  bottomupLocked: LockedFields;
  rationaleStrategy: RationaleStrategy | null;
  rationale: { title: string; narration: string } | null;
  slides: Slide[];
  chosenSlideIds: string[];
}

export const emptyLocks = (): LockedFields => ({ contribution: false, clusters: {} });

export const initialState: AppState = {
  scholarUrl: "",
  intent: "",
  papers: [],
  paperTopics: null,
  selectedPaperIds: [],
  framework: "parallel",
  sparks: [],
  sparksMeta: null,
  topdownPerspective: null,
  topdownLocked: emptyLocks(),
  paperGrouping: [
    { id: "g1", label: "", paperIds: [] },
    { id: "g2", label: "", paperIds: [] },
    { id: "g3", label: "", paperIds: [] },
  ],
  bottomupPerspective: null,
  bottomupLocked: emptyLocks(),
  rationaleStrategy: null,
  rationale: null,
  slides: [],
  chosenSlideIds: [],
};

export type Mode = "topdown" | "bottomup";

export type Action =
  | { type: "set"; patch: Partial<AppState> }
  | { type: "pickPerspective"; mode: Mode; perspective: Perspective; label: string }
  | { type: "editPerspective"; mode: Mode; perspective: Perspective }
  | { type: "commitRound"; mode: Mode; edited: Perspective; regenerated: Perspective }
  | { type: "revert"; mode: Mode; index: number }
  | { type: "setLocks"; mode: Mode; locked: LockedFields }
  | { type: "addSlide"; slide: Slide }
  | { type: "updateSlide"; slide: Slide }
  | { type: "removeSlide"; id: string }
  | { type: "reset" };

const key = (mode: Mode): "topdownPerspective" | "bottomupPerspective" => (mode === "topdown" ? "topdownPerspective" : "bottomupPerspective");
const lockKey = (mode: Mode): "topdownLocked" | "bottomupLocked" => (mode === "topdown" ? "topdownLocked" : "bottomupLocked");

function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case "set":
      return { ...s, ...a.patch };
    case "pickPerspective": {
      const locks = emptyLocks();
      // Bottom-up: the researcher's paper grouping is kept by default.
      if (a.mode === "bottomup") for (const c of a.perspective.clusters) locks.clusters[c.id] = { theme: false, papers: true };
      return {
        ...s,
        [key(a.mode)]: { current: a.perspective, history: [{ label: a.label, perspective: a.perspective, at: Date.now() }] },
        [lockKey(a.mode)]: locks,
      };
    }
    case "editPerspective": {
      const v = s[key(a.mode)];
      return v ? { ...s, [key(a.mode)]: { ...v, current: a.perspective } } : s;
    }
    case "commitRound": {
      const v = s[key(a.mode)];
      if (!v) return s;
      const history = [...v.history];
      const last = history[history.length - 1];
      if (JSON.stringify(last.perspective) !== JSON.stringify(a.edited))
        history.push({ label: "edited", perspective: a.edited, at: Date.now() });
      history.push({ label: "regenerated", perspective: a.regenerated, at: Date.now() });
      return { ...s, [key(a.mode)]: { current: a.regenerated, history } };
    }
    case "revert": {
      const v = s[key(a.mode)];
      return v ? { ...s, [key(a.mode)]: { ...v, current: v.history[a.index].perspective } } : s;
    }
    case "setLocks":
      return { ...s, [lockKey(a.mode)]: a.locked };
    case "addSlide":
      return { ...s, slides: [...s.slides, a.slide], chosenSlideIds: [...s.chosenSlideIds, a.slide.id] };
    case "updateSlide":
      return { ...s, slides: s.slides.map((x) => (x.id === a.slide.id ? a.slide : x)) };
    case "removeSlide":
      return { ...s, slides: s.slides.filter((x) => x.id !== a.id), chosenSlideIds: s.chosenSlideIds.filter((x) => x !== a.id) };
    case "reset":
      return initialState;
  }
}

const STORAGE = "narrative-studio-state-v1";
const Ctx = createContext<{ state: AppState; dispatch: Dispatch<Action> } | null>(null);

export function StateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState, (init) => {
    try {
      const saved = localStorage.getItem(STORAGE);
      return saved ? { ...init, ...JSON.parse(saved) } : init;
    } catch {
      return init;
    }
  });
  useEffect(() => {
    localStorage.setItem(STORAGE, JSON.stringify(state));
  }, [state]);
  return <Ctx.Provider value={{ state, dispatch }}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

export const selectedPapers = (s: AppState) => s.papers.filter((p) => s.selectedPaperIds.includes(p.id));
