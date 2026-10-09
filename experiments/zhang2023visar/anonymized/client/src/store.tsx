import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Draft, DraftSpan, NodeRef, OutlineNode } from "../../shared/types";
import { sectionSignature } from "../../shared/outline";

/** Persisted workspace: r1 notes, r9 outline, r13 draft, with earlier versions kept. */
export interface Workspace {
  notes: string; // r1
  topic: string; // r2 (kept for prompts)
  outline: OutlineNode | null; // r9
  outlineHistory: OutlineNode[];
  draft: Draft; // r13
  draftHistory: Draft[];
  /** section id → outline signature at the time the section text was generated (P5 change detection) */
  drafted: Record<string, string>;
}

export type FlowKind = "brainstorm" | "expand" | "siblings" | "critique" | "consistency" | "alternatives" | "rewrite";
export interface Flow {
  kind: FlowKind;
  nodeId?: string;
  span?: DraftSpan;
  focus?: string;
  key: number;
}

interface UI {
  selectedNodeId: string | null; // r23/r36/r42/r51/r62 …
  draftSpan: DraftSpan | null; // r29/r50/r55/r60 …
  matchedNode: NodeRef | null; // r61
  matchedSpan: DraftSpan | null; // r63
  flow: Flow | null;
  busy: string | null;
}

const EMPTY: Workspace = { notes: "", topic: "", outline: null, outlineHistory: [], draft: [], draftHistory: [], drafted: {} };
const KEY = "system-x-workspace-v1";

function useStoreValue() {
  const [ws, setWs] = useState<Workspace>(() => {
    try {
      return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      return EMPTY;
    }
  });
  const [ui, setUi] = useState<UI>({ selectedNodeId: null, draftSpan: null, matchedNode: null, matchedSpan: null, flow: null, busy: null });
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(ws)), [ws]);

  const actions = useMemo(
    () => ({
      setNotes: (notes: string) => setWs((w) => ({ ...w, notes })),
      setTopic: (topic: string) => setWs((w) => ({ ...w, topic })),
      /** a new version of r9; the previous one is kept for undo */
      commitOutline: (outline: OutlineNode) =>
        setWs((w) => ({ ...w, outline, outlineHistory: w.outline ? [...w.outlineHistory, w.outline].slice(-50) : w.outlineHistory })),
      undoOutline: () =>
        setWs((w) => (w.outlineHistory.length ? { ...w, outline: w.outlineHistory[w.outlineHistory.length - 1], outlineHistory: w.outlineHistory.slice(0, -1) } : w)),
      /** a new version of r13; `syncedFrom` marks which sections were (re)generated from the given outline */
      commitDraft: (draft: Draft, syncedFrom?: { outline: OutlineNode; ids: string[] }) =>
        setWs((w) => {
          const drafted = { ...w.drafted };
          if (syncedFrom)
            for (const id of syncedFrom.ids) {
              const s = syncedFrom.outline.children.find((c) => c.id === id);
              if (s) drafted[id] = sectionSignature(s);
            }
          return { ...w, draft, drafted, draftHistory: [...w.draftHistory, w.draft].slice(-50) };
        }),
      /** small, frequent text edits (P11) update in place but snapshot at most every few seconds */
      editDraftInPlace: (draft: Draft) => setWs((w) => ({ ...w, draft })),
      snapshotDraft: () => setWs((w) => ({ ...w, draftHistory: [...w.draftHistory, w.draft].slice(-50) })),
      undoDraft: () =>
        setWs((w) => (w.draftHistory.length ? { ...w, draft: w.draftHistory[w.draftHistory.length - 1], draftHistory: w.draftHistory.slice(0, -1) } : w)),
      reset: () => setWs(EMPTY),
      setUi: (patch: Partial<UI>) => setUi((u) => ({ ...u, ...patch })),
      openFlow: (f: Omit<Flow, "key">) => setUi((u) => ({ ...u, flow: { ...f, key: Date.now() } })),
      closeFlow: () => setUi((u) => ({ ...u, flow: null })),
    }),
    [],
  );
  return { ws, ui, ...actions };
}

type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  const v = useStoreValue();
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error("no store");
  return v;
}
