import type { AnalogyRecord, CandidateRaw, Explainer, Inputs, RefineRequest } from "./schema";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  overview: (i: Inputs) => post<{ overview: string }>("/api/overview", i),
  candidates: (i: Inputs) => post<{ candidates: CandidateRaw[] }>("/api/candidates", i),
  refine: (r: RefineRequest) => post<AnalogyRecord>("/api/refine", r),
  explainer: (overview: string, kept: string[]) => post<Explainer>("/api/explainer", { overview, kept }),
};
