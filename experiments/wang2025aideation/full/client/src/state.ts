// Application state. Field names trace to design.json identifiers (without version suffix).
import type { Keywords, RefImage } from "../../shared/types.ts";

export type RoundKind = "brainstorm" | "image-brainstorm" | "combine" | "refine" | "next-scene";
export type Status = "pending" | "done" | "error";

/** One item of ideas / image_ideas / combined_images / instruction_refined_images / next_ideas, with its description and keywords. */
export interface Idea {
  id: string;
  roundId: string;
  title: string;
  description: string; // *_descriptions item
  creativeScore: number; // creative_scores item used
  keywords?: Keywords; // *_keywords item
  keywordsStatus: Status;
  imageUrl?: string; // generated visual
  imageStatus: Status;
  imageError?: string;
}

export type RoundStep = "captioning" | "describing" | "extracting" | "painting" | "done" | "error";

/** A collection produced by one run of a process; kept so earlier rounds stay comparable. */
export interface Round {
  id: string;
  kind: RoundKind;
  createdAt: number;
  step: RoundStep;
  error?: string;
  ideaIds: string[];
  input: {
    designInstruction?: string;
    inputImageUrl?: string;
    imageCaption?: string; // image_caption
    parentIdeaId?: string;
    searchKeyword?: string;
    referenceImage?: RefImage;
    referenceCaption?: string; // reference_caption
    refinementInstruction?: string;
    nextSceneInstruction?: string;
    creativeScores: number[];
  };
}

export interface References {
  keyword: string; // search_keyword
  images: RefImage[]; // reference_images
  nextOffset: number | null;
  loading: boolean;
  error?: string;
}

export interface AppState {
  designInstruction: string;
  creativity: { low: number; high: number };
  inputImage?: { id: string; url: string };
  rounds: Round[];
  ideas: Record<string, Idea>;
  selectedIdeaId?: string; // idea / idea_description / keywords
  references?: References;
  pickedReferenceId?: string; // reference_image
}

export const initialState: AppState = {
  designInstruction: "",
  creativity: { low: 0.2, high: 0.9 },
  rounds: [],
  ideas: {},
};

export type Action =
  | { type: "setInstruction"; value: string }
  | { type: "setCreativity"; low: number; high: number }
  | { type: "setInputImage"; image?: { id: string; url: string } }
  | { type: "addRound"; round: Round }
  | { type: "updateRound"; id: string; patch: Partial<Round> }
  | { type: "setRoundInput"; id: string; patch: Partial<Round["input"]> }
  | { type: "addIdeas"; roundId: string; ideas: Idea[] }
  | { type: "updateIdea"; id: string; patch: Partial<Idea> }
  | { type: "selectIdea"; id?: string }
  | { type: "setReferences"; refs?: References }
  | { type: "appendReferences"; keyword: string; images: RefImage[]; nextOffset: number | null }
  | { type: "pickReference"; id?: string }
  | { type: "deleteRound"; id: string }
  | { type: "reset" };

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case "setInstruction":
      return { ...s, designInstruction: a.value };
    case "setCreativity":
      return { ...s, creativity: { low: a.low, high: a.high } };
    case "setInputImage":
      return { ...s, inputImage: a.image };
    case "addRound":
      return { ...s, rounds: [a.round, ...s.rounds] };
    case "updateRound":
      return { ...s, rounds: s.rounds.map((r) => (r.id === a.id ? { ...r, ...a.patch } : r)) };
    case "setRoundInput":
      return { ...s, rounds: s.rounds.map((r) => (r.id === a.id ? { ...r, input: { ...r.input, ...a.patch } } : r)) };
    case "addIdeas": {
      const ideas = { ...s.ideas };
      for (const i of a.ideas) ideas[i.id] = i;
      return {
        ...s,
        ideas,
        rounds: s.rounds.map((r) => (r.id === a.roundId ? { ...r, ideaIds: a.ideas.map((i) => i.id) } : r)),
      };
    }
    case "updateIdea": {
      const cur = s.ideas[a.id];
      if (!cur) return s;
      return { ...s, ideas: { ...s.ideas, [a.id]: { ...cur, ...a.patch } } };
    }
    case "selectIdea":
      return { ...s, selectedIdeaId: a.id };
    case "setReferences":
      return {
        ...s,
        references: a.refs,
        pickedReferenceId: a.refs?.keyword === s.references?.keyword ? s.pickedReferenceId : undefined,
      };
    case "appendReferences": {
      if (!s.references || s.references.keyword !== a.keyword) return s;
      const seen = new Set(s.references.images.map((i) => i.id));
      return {
        ...s,
        references: {
          ...s.references,
          images: [...s.references.images, ...a.images.filter((i) => !seen.has(i.id))],
          nextOffset: a.nextOffset,
          loading: false,
          error: undefined,
        },
      };
    }
    case "pickReference":
      return { ...s, pickedReferenceId: a.id };
    case "deleteRound": {
      const round = s.rounds.find((r) => r.id === a.id);
      const ideas = { ...s.ideas };
      round?.ideaIds.forEach((id) => delete ideas[id]);
      return {
        ...s,
        ideas,
        rounds: s.rounds.filter((r) => r.id !== a.id),
        selectedIdeaId: s.selectedIdeaId && ideas[s.selectedIdeaId] ? s.selectedIdeaId : undefined,
      };
    }
    case "reset":
      return initialState;
  }
}

const KEY = "concept-ideation-state-v1";

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return initialState;
    const s = JSON.parse(raw) as AppState;
    // Anything in flight when the page closed did not finish.
    for (const r of s.rounds) if (r.step !== "done" && r.step !== "error") Object.assign(r, { step: "error", error: "interrupted" });
    for (const i of Object.values(s.ideas)) {
      if (i.imageStatus === "pending") Object.assign(i, { imageStatus: "error", imageError: "interrupted" });
      if (i.keywordsStatus === "pending") i.keywordsStatus = "error";
    }
    if (s.references) s.references.loading = false;
    return { ...initialState, ...s };
  } catch {
    return initialState;
  }
}

export function saveState(s: AppState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* quota — ignore */
  }
}

export const uid = () => Math.random().toString(36).slice(2, 10);
