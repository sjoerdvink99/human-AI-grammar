// Application state. Names follow the design's identifiers (without version suffixes);
// earlier versions of text, outline and draft are kept so they can be reverted.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Draft } from "../shared/draft.ts";
import type { AspectPoints, Outline } from "../shared/outline.ts";

export interface PlanState {
  argument: string; // argument_1
  aspects: string[]; // aspects_1*
  selectedAspects: string[]; // selected_aspects_1*
  discussionPoints: AspectPoints[]; // discussion_points_1*
  selectedPoints: string[]; // selected_discussion_points_1*, keys from pointKey()
}

export interface Doc {
  text: string; // text_n
  textVersions: string[];
  plan: PlanState;
  outline: Outline | null; // outline_n
  outlineVersions: Outline[];
  draft: Draft | null; // draft_n
  draftVersions: Draft[];
}

export const pointKey = (aspect: string, point: string) => `${aspect}␟${point}`;

const KEY = "system-x-doc-v1";
const MAX_VERSIONS = 50;

export const emptyDoc = (): Doc => ({
  text: "",
  textVersions: [],
  plan: { argument: "", aspects: [], selectedAspects: [], discussionPoints: [], selectedPoints: [] },
  outline: null,
  outlineVersions: [],
  draft: null,
  draftVersions: [],
});

function load(): Doc {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...emptyDoc(), ...JSON.parse(raw) };
  } catch {
    /* ignore corrupt storage */
  }
  return emptyDoc();
}

type Updater<T> = T | ((prev: T) => T);
const apply = <T,>(u: Updater<T>, prev: T): T => (typeof u === "function" ? (u as (p: T) => T)(prev) : u);

export function useDoc() {
  const [doc, setDoc] = useState<Doc>(load);
  const ref = useRef(doc);
  ref.current = doc;

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(doc));
  }, [doc]);

  const update = useCallback((fn: (d: Doc) => Doc) => {
    setDoc((d) => {
      const next = fn(d);
      ref.current = next;
      return next;
    });
  }, []);

  const actions = {
    /** latest state, for async steps that finish after other edits */
    get: () => ref.current,
    setText: (text: string) => update((d) => ({ ...d, text })),
    /** keep the current text as an earlier version (called when an edit session starts) */
    snapshotText: () =>
      update((d) => (d.textVersions.at(-1) === d.text ? d : { ...d, textVersions: [...d.textVersions, d.text].slice(-MAX_VERSIONS) })),
    setPlan: (u: Updater<PlanState>) => update((d) => ({ ...d, plan: apply(u, d.plan) })),
    commitOutline: (u: Updater<Outline | null>) =>
      update((d) => {
        const next = apply(u, d.outline);
        if (next === d.outline) return d;
        return {
          ...d,
          outline: next,
          outlineVersions: d.outline ? [...d.outlineVersions, d.outline].slice(-MAX_VERSIONS) : d.outlineVersions,
        };
      }),
    undoOutline: () =>
      update((d) => (d.outlineVersions.length ? { ...d, outline: d.outlineVersions.at(-1)!, outlineVersions: d.outlineVersions.slice(0, -1) } : d)),
    commitDraft: (u: Updater<Draft | null>) =>
      update((d) => {
        const next = apply(u, d.draft);
        if (next === d.draft) return d;
        return { ...d, draft: next, draftVersions: d.draft ? [...d.draftVersions, d.draft].slice(-MAX_VERSIONS) : d.draftVersions };
      }),
    undoDraft: () =>
      update((d) => (d.draftVersions.length ? { ...d, draft: d.draftVersions.at(-1)!, draftVersions: d.draftVersions.slice(0, -1) } : d)),
    reset: () => update(() => emptyDoc()),
  };
  return [doc, actions] as const;
}

export type Actions = ReturnType<typeof useDoc>[1];
