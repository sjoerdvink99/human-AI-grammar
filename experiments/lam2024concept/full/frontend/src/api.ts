import type { AppState, ConceptDetailData, ConceptSpec, Filter, Job, Settings, SliceDetailData } from "./types";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail); } catch { /* ignore */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

export const api = {
  state: () => req<AppState>("GET", "/api/state"),
  job: () => req<Job>("GET", "/api/job"),
  upload: (f: File) => { const fd = new FormData(); fd.append("file", f); return req<AppState>("POST", "/api/dataset", fd); },
  sample: () => req<AppState>("POST", "/api/dataset/sample"),
  settings: (s: Settings) => req<AppState>("PUT", "/api/settings", s),
  prepare: () => req<AppState>("POST", "/api/prepare"),
  induce: () => req<Job>("POST", "/api/induce"),
  addSlice: (name: string, filters: Filter[]) => req<AppState>("POST", "/api/slices", { name, filters }),
  deleteSlice: (id: string) => req<AppState>("DELETE", `/api/slices/${id}`),
  sliceDetail: (id: string) => req<SliceDetailData>("GET", `/api/slices/${id}`),
  conceptDetail: (id: string) => req<ConceptDetailData>("GET", `/api/concepts/${id}`),
  addConcept: (s: ConceptSpec, origin = "custom") => req<Job>("POST", "/api/concepts", { ...s, origin }),
  editConcept: (id: string, s: ConceptSpec) => req<Job>("PUT", `/api/concepts/${id}`, s),
  deleteConcept: (id: string) => req<AppState>("DELETE", `/api/concepts/${id}`),
  merge: (ids: string[]) => req<Job>("POST", "/api/refine/merge", { concept_ids: ids }),
  split: (id: string) => req<Job>("POST", "/api/refine/split", { concept_id: id }),
  threshold: (t: number) => req<AppState>("PUT", "/api/threshold", { threshold: t }),
};
