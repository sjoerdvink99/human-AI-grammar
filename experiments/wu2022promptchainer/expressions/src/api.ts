import type { Hooks } from "./engine/steps";
import type { ModelRole, Rec, Value } from "./engine/types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data as T;
}

export async function callModel(req: { role: ModelRole; system?: string; prompt: string }): Promise<string> {
  const r = await post<{ text: string }>("/api/model", req);
  return r.text;
}

export function youtube(q: string, maxResults: number): Promise<Rec[]> {
  return post<Rec[]>("/api/youtube", { q, maxResults });
}

// Pending human-select requests (P11), resolved from the UI.
type Pending = { nodeId: string; items: Value[]; resolve: (v: Value) => void; reject: (e: Error) => void };
let pending: Pending | null = null;
const subs = new Set<() => void>();
export const humanSelectBus = {
  get: () => pending,
  subscribe(cb: () => void) {
    subs.add(cb);
    return () => {
      subs.delete(cb);
    };
  },
  choose(v: Value) {
    const p = pending;
    pending = null;
    subs.forEach((s) => s());
    p?.resolve(v);
  },
  cancel() {
    const p = pending;
    pending = null;
    subs.forEach((s) => s());
    p?.reject(new Error("Selection cancelled"));
  },
};

export const hooks: Hooks = {
  model: callModel,
  youtube,
  humanSelect: (nodeId, items) =>
    new Promise((resolve, reject) => {
      pending = { nodeId, items, resolve, reject };
      subs.forEach((s) => s());
    }),
};
