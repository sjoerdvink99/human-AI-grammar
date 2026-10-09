/**
 * Application state, named after the design's identifiers.
 *  r2  — search results (ReferenceImage[])
 *  r3  — the collage canvas (Canvas), with version history (undo/redo)
 *  r11 — prompt text
 *  r16 — renderings (Rendering[]), version tag records which process produced it
 */
import { useReducer } from "react";

export const CANVAS_W = 512;
export const CANVAS_H = 512;

export interface ReferenceImage {
  id: string;
  title: string;
  src: string;
  creator?: string;
  license?: string;
  sourceUrl?: string;
}

export interface Layer {
  id: string;
  kind: "image" | "paint" | "rendering";
  name: string;
  /** bitmap source (data URL or same-origin URL); its natural size is the layer's pixel resolution */
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  visible: boolean;
}

/** r3: artifact visual */
export interface Canvas {
  layers: Layer[];
}

export type RenderingVersion = "r16_1" | "r16_2" | "r16_3";

/** r16: artifact visual (SVG produced by the model) */
export interface Rendering {
  id: string;
  version: RenderingVersion;
  status: "pending" | "done" | "error";
  svg?: string;
  error?: string;
  createdAt: number;
  durationMs?: number;
  /** a short description of the inputs, e.g. the prompt */
  label: string;
  /** decomposition/mask images that conditioned this rendering, for inspection */
  inputs: { id: string; name: string; src: string }[];
  /** request payload, kept so the same operation can be regenerated */
  request: { endpoint: string; body: unknown };
}

export interface AppState {
  /** r3 versions; history[cursor] is the current r3 */
  history: Canvas[];
  cursor: number;
  selectedLayerId: string | null;
  renderings: Rendering[];
  /** r19: selected rendering */
  selectedRenderingId: string | null;
  prompt: string;
}

export type Action =
  | { type: "commitCanvas"; canvas: Canvas; select?: string | null }
  | { type: "previewCanvas"; canvas: Canvas }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "selectLayer"; id: string | null }
  | { type: "setPrompt"; prompt: string }
  | { type: "addRendering"; rendering: Rendering }
  | { type: "updateRendering"; id: string; patch: Partial<Rendering> }
  | { type: "removeRendering"; id: string }
  | { type: "selectRendering"; id: string | null };

const MAX_HISTORY = 40;

export function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case "commitCanvas": {
      const history = [...s.history.slice(0, s.cursor + 1), a.canvas].slice(-MAX_HISTORY);
      return {
        ...s,
        history,
        cursor: history.length - 1,
        selectedLayerId: a.select === undefined ? s.selectedLayerId : a.select,
      };
    }
    case "previewCanvas": {
      // live update during a drag; replaces current version without a history entry
      const history = s.history.slice();
      history[s.cursor] = a.canvas;
      return { ...s, history };
    }
    case "undo":
      return { ...s, cursor: Math.max(0, s.cursor - 1) };
    case "redo":
      return { ...s, cursor: Math.min(s.history.length - 1, s.cursor + 1) };
    case "selectLayer":
      return { ...s, selectedLayerId: a.id };
    case "setPrompt":
      return { ...s, prompt: a.prompt };
    case "addRendering":
      return { ...s, renderings: [a.rendering, ...s.renderings] };
    case "updateRendering":
      return { ...s, renderings: s.renderings.map((r) => (r.id === a.id ? { ...r, ...a.patch } : r)) };
    case "removeRendering":
      return {
        ...s,
        renderings: s.renderings.filter((r) => r.id !== a.id),
        selectedRenderingId: s.selectedRenderingId === a.id ? null : s.selectedRenderingId,
      };
    case "selectRendering":
      return { ...s, selectedRenderingId: a.id };
  }
}

const STORAGE_KEY = "system-x-state-v1";

export function emptyState(): AppState {
  return {
    history: [{ layers: [] }],
    cursor: 0,
    selectedLayerId: null,
    renderings: [],
    selectedRenderingId: null,
    prompt: "",
  };
}

function initial(): AppState {
  const base = emptyState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as { canvas: Canvas; renderings: Rendering[]; prompt: string };
    return {
      ...base,
      history: [saved.canvas ?? { layers: [] }],
      renderings: (saved.renderings ?? []).filter((r) => r.status === "done"),
      prompt: saved.prompt ?? "",
    };
  } catch {
    return base;
  }
}

export function persist(s: AppState) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        canvas: s.history[s.cursor],
        // conditioning images and request payloads are large; only the result is kept across reloads
        renderings: s.renderings
          .filter((r) => r.status === "done")
          .slice(0, 12)
          .map((r) => ({ ...r, inputs: [], request: { endpoint: r.request.endpoint, body: null } })),
        prompt: s.prompt,
      }),
    );
  } catch {
    /* quota exceeded — persistence is best-effort */
  }
}

export function useAppState() {
  return useReducer(reducer, undefined, initial);
}

export const currentCanvas = (s: AppState) => s.history[s.cursor];

let counter = 0;
export const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(counter++).toString(36)}`;
