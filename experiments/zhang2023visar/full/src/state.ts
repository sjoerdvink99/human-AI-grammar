// Application state types and persistence.
import type { Draft, Outline } from "./shared/types";
import { emptyOutline } from "./shared/outline";
import { emptyDraft } from "./shared/draft";

/** The active flow shown in the right-hand panel. */
export type Panel =
  | { type: "recommend"; mode: "argument"; argument: string }
  | { type: "recommend"; mode: "elaborate"; nodeId: string }
  | { type: "counterarguments"; nodeId: string }
  | { type: "evidence"; nodeId: string }
  | { type: "fallacies"; nodeId: string }
  | { type: "alternatives"; nodeId: string }
  | { type: "refine"; nodeId: string }
  | { type: "dependents"; parentId: string }
  | null;

export interface Version {
  at: number;
  label: string;
  outline: Outline;
  draft: Draft;
}

export interface Persisted {
  notes: string; // text
  outline: Outline;
  draft: Draft;
  lazy: boolean;
  versions: Version[];
}

const KEY = "system-x-doc-v1";

export function load(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return { notes: "", outline: emptyOutline(), draft: emptyDraft(), lazy: false, versions: [] };
}

export function save(p: Persisted) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* quota: ignore */
  }
}

/** Actions panels use to change shared state. */
export interface Actions {
  setOutline: (f: (o: Outline) => Outline, label?: string) => void;
  replaceBlock: (nodeId: string, text: string, label: string) => void;
  /** Generate draft blocks for nodes; resolves when merged. Uses the latest outline. */
  generate: (ids: string[], opts?: { dependency?: boolean; label?: string }) => Promise<void>;
  closePanel: () => void;
  setPanel: (p: Panel) => void;
  focus: (nodeId: string | null, from: "outline" | "text") => void;
  getLatest: () => { outline: Outline; draft: Draft };
}
