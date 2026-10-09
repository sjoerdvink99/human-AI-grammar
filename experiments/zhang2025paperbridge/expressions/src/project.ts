// Application state: one project, persisted in localStorage. Field names follow design identifiers.
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type {
  Framework,
  Paper,
  PaperGrouping,
  PaperTopics,
  Perspective,
  RationaleStrategy,
  Slide,
} from "../shared/types.ts";

export interface PerspectiveVersion {
  perspective: Perspective;
  origin: "spark" | "generated" | "edited" | "refined" | "restored";
  at: number;
}

export interface Project {
  scholarUrl: string; // scholar_url_1
  intent: string; // intent_1
  papers: Paper[] | null; // papers_1*
  paperTopicsOriginal: PaperTopics | null; // paper_topics_1 (model)
  paperTopics: PaperTopics | null; // paper_topics_2 (human-modified)
  selectedPaperIds: string[]; // selected_papers_1*
  selectionConfirmed: boolean;
  topdown: {
    framework: Framework | null; // framework_1
    candidates: Perspective[]; // candidate_perspectives_1*
    embeddings: number[][]; // embeddings_1*
    scores: number[]; // scores_1*
    sparkIdx: number[]; // sparks_1*
    history: PerspectiveVersion[]; // topdown_perspective_1, _2, … (latest last)
  };
  bottomup: {
    framework: Framework | null; // framework_2
    grouping: PaperGrouping; // paper_grouping_1
    history: PerspectiveVersion[]; // bottomup_perspective_1, _2, …
  };
  rationale: {
    strategy: RationaleStrategy | null; // rationale_strategy_1
    text: string | null; // rationale_1
    confirmed: boolean; // rationale_confirmation_1
  };
  slides: Slide[]; // slide_1, slide_2, slide_3
}

export const emptyProject = (): Project => ({
  scholarUrl: "",
  intent: "",
  papers: null,
  paperTopicsOriginal: null,
  paperTopics: null,
  selectedPaperIds: [],
  selectionConfirmed: false,
  topdown: { framework: null, candidates: [], embeddings: [], scores: [], sparkIdx: [], history: [] },
  bottomup: {
    framework: null,
    grouping: { groups: [{ name: "Group A", paperIds: [] }, { name: "Group B", paperIds: [] }] },
    history: [],
  },
  rationale: { strategy: null, text: null, confirmed: false },
  slides: [],
});

const KEY = "system-x-project-v1";

export function useProject() {
  const [project, setProject] = useState<Project>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return { ...emptyProject(), ...JSON.parse(raw) };
    } catch {
      /* ignore */
    }
    return emptyProject();
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(project));
    } catch {
      /* quota: ignore */
    }
  }, [project]);
  return [project, setProject] as const;
}

export type SetProject = Dispatch<SetStateAction<Project>>;

export const latest = (h: PerspectiveVersion[]): Perspective | null => (h.length ? h[h.length - 1].perspective : null);

export function selectedPapers(p: Project): Paper[] {
  const ids = new Set(p.selectedPaperIds);
  return (p.papers ?? []).filter((x) => ids.has(x.id));
}
