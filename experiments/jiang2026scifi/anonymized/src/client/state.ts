// Client state for r1 (concept map) and r2 (dataset), with version history for r1.
import { useCallback, useEffect, useState } from "react";
import Papa from "papaparse";
import type { ConceptMap, ConceptNode, Dataset, Suggestion } from "../shared/types";

const KEY = "systemx:v1";

let counter = 0;
export const newId = () => `n${Date.now().toString(36)}${(counter++).toString(36)}`;

/** r1_1: the seed map — a single root concept. */
export function seedMap(label = "What drives employee attrition?"): ConceptMap {
  const id = newId();
  return {
    rootId: id,
    nodes: { [id]: { id, label, description: "", columns: [], parentId: null, childIds: [], origin: "seed" } },
  };
}

export function parseCsv(name: string, text: string): Dataset {
  const res = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  const [header, ...rows] = res.data;
  if (!header || header.length === 0) throw new Error("CSV has no header row");
  return { name, columns: header.map((h) => h.trim()), rows: rows.map((r) => header.map((_, i) => (r[i] ?? "").trim())) };
}

// ---- pure graph edits (P1: [human expand] and [human modify]) ----

export function addChild(map: ConceptMap, parentId: string, init: Partial<ConceptNode> = {}): [ConceptMap, string] {
  const id = newId();
  const node: ConceptNode = {
    id,
    label: init.label ?? "New concept",
    description: init.description ?? "",
    columns: init.columns ?? [],
    parentId,
    childIds: [],
    origin: init.origin ?? "human",
  };
  const parent = map.nodes[parentId];
  return [
    { ...map, nodes: { ...map.nodes, [id]: node, [parentId]: { ...parent, childIds: [...parent.childIds, id] } } },
    id,
  ];
}

export function updateNode(map: ConceptMap, id: string, patch: Partial<ConceptNode>): ConceptMap {
  return { ...map, nodes: { ...map.nodes, [id]: { ...map.nodes[id], ...patch } } };
}

export function descendants(map: ConceptMap, id: string): string[] {
  const out: string[] = [];
  const walk = (x: string) => {
    out.push(x);
    map.nodes[x].childIds.forEach(walk);
  };
  walk(id);
  return out;
}

export function deleteNode(map: ConceptMap, id: string): ConceptMap {
  if (id === map.rootId) return map;
  const node = map.nodes[id];
  const gone = new Set(descendants(map, id));
  const nodes: ConceptMap["nodes"] = {};
  for (const [k, v] of Object.entries(map.nodes)) if (!gone.has(k)) nodes[k] = v;
  const parent = nodes[node.parentId!];
  nodes[parent.id] = { ...parent, childIds: parent.childIds.filter((c) => c !== id) };
  return { ...map, nodes };
}

export function moveNode(map: ConceptMap, id: string, newParentId: string): ConceptMap {
  if (id === map.rootId || descendants(map, id).includes(newParentId)) return map;
  const node = map.nodes[id];
  const oldParent = map.nodes[node.parentId!];
  const nodes = { ...map.nodes };
  nodes[oldParent.id] = { ...oldParent, childIds: oldParent.childIds.filter((c) => c !== id) };
  const np = nodes[newParentId];
  nodes[newParentId] = { ...np, childIds: [...np.childIds, id] };
  nodes[id] = { ...node, parentId: newParentId };
  return { ...map, nodes };
}

/** P2/P3 [human modify]: integrate accepted suggestions into the map as children or siblings. */
export function integrateSuggestions(
  map: ConceptMap,
  focusId: string,
  kind: "children" | "siblings",
  accepted: Suggestion[],
  origin: "data" | "knowledge",
): ConceptMap {
  const parentId = kind === "children" ? focusId : map.nodes[focusId].parentId ?? focusId;
  let m = map;
  for (const s of accepted) {
    [m] = addChild(m, parentId, { label: s.label, description: s.description, columns: s.columns, origin });
  }
  return m;
}

// ---- persistent store with r1 history ----

interface Stored {
  history: ConceptMap[];
  index: number;
  dataset: Dataset | null;
}

export function useStore() {
  const [state, setState] = useState<Stored>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw) as Stored;
    } catch {
      /* ignore */
    }
    return { history: [seedMap()], index: 0, dataset: null };
  });

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    if (state.dataset) return;
    fetch("/sample-employees.csv")
      .then((r) => r.text())
      .then((t) => setState((s) => (s.dataset ? s : { ...s, dataset: parseCsv("sample-employees.csv", t) })))
      .catch(() => undefined);
  }, [state.dataset]);

  const map = state.history[state.index];

  /** Commit a new version of r1 (keeps earlier versions for undo/redo). */
  const commit = useCallback((next: ConceptMap) => {
    setState((s) => {
      const history = [...s.history.slice(0, s.index + 1), next].slice(-100);
      return { ...s, history, index: history.length - 1 };
    });
  }, []);

  return {
    map,
    dataset: state.dataset,
    version: state.index + 1,
    canUndo: state.index > 0,
    canRedo: state.index < state.history.length - 1,
    commit,
    undo: () => setState((s) => ({ ...s, index: Math.max(0, s.index - 1) })),
    redo: () => setState((s) => ({ ...s, index: Math.min(s.history.length - 1, s.index + 1) })),
    setDataset: (d: Dataset) => setState((s) => ({ ...s, dataset: d })),
    reset: () => setState((s) => ({ history: [seedMap()], index: 0, dataset: s.dataset })),
  };
}

export async function api<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j as T;
}
