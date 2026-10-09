import * as d3 from "d3";
import type { ConceptNode, RecommendResult, TopicDocument, DocumentDetail, Workspace } from "./types";

/** Frontend state: the shared workspace from the backend plus the human selections. */
export interface State {
  workspace: Workspace | null;
  selected_topic: string | null;        // selected_topic_1
  topic_documents: TopicDocument[];     // topic_documents_1
  topic_documents_total: number;
  selected_document: DocumentDetail | null; // selected_document_1 + document_keywords_1
  selected_words: Set<string>;          // selected_words_1
  recommend: RecommendResult | null;    // quality_scores_1, recommendations_1, recommendation_1, target_region_1
  busy: string | null;
}

export const state: State = {
  workspace: null,
  selected_topic: null,
  topic_documents: [],
  topic_documents_total: 0,
  selected_document: null,
  selected_words: new Set(),
  recommend: null,
  busy: null,
};

type Listener = () => void;
const listeners: Listener[] = [];
export function subscribe(fn: Listener) { listeners.push(fn); }
export function emit() { for (const fn of listeners) fn(); }

export function setWorkspace(ws: Workspace) {
  state.workspace = ws;
  const known = new Set(ws.word_positions.map((p) => p.word));
  state.selected_words = new Set([...state.selected_words].filter((w) => known.has(w)));
  emit();
}

// ---- concept helpers ----------------------------------------------------------------
export function walkConcepts(root: ConceptNode): ConceptNode[] {
  const out: ConceptNode[] = [];
  const rec = (n: ConceptNode) => { out.push(n); n.children.forEach(rec); };
  rec(root);
  return out;
}

export function conceptNodes(): ConceptNode[] {
  return state.workspace ? walkConcepts(state.workspace.concept_hierarchy).filter((n) => n.id !== "root") : [];
}

export function wordOwner(): Map<string, ConceptNode> {
  const m = new Map<string, ConceptNode>();
  for (const n of conceptNodes()) for (const w of n.words) m.set(w.word, n);
  return m;
}

const palette = [...d3.schemeTableau10, ...d3.schemeSet2, ...d3.schemeDark2];
const colorOf = new Map<string, string>();
export function conceptColor(id: string | null | undefined): string {
  if (!id) return "#b9b9b9";
  if (!colorOf.has(id)) colorOf.set(id, palette[colorOf.size % palette.length]);
  return colorOf.get(id)!;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  state.busy = label;
  emit();
  try {
    return await fn();
  } catch (e) {
    toast((e as Error).message, true);
    return undefined;
  } finally {
    state.busy = null;
    emit();
  }
}

export function toast(msg: string, error = false) {
  const t = el("div", { class: `toast${error ? " error" : ""}` }, msg);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), error ? 7000 : 3000);
}
