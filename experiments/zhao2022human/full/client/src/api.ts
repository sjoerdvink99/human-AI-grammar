import type { Job, ServerState } from "./types";
async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}
export const api = {
  state: () => req<ServerState>("GET", "/api/state"),
  job: () => req<Job>("GET", "/api/job"),
  pipeline: (model: string, layer: string) => req("POST", "/api/pipeline", { model, layer }),
  createConcept: (name: string, labeled: unknown[]) => req<{ id: string }>("POST", "/api/concepts", { name, labeled }),
  updateConcept: (id: string, body: unknown) => req("PUT", `/api/concepts/${id}`, body),
  deleteConcept: (id: string) => req("DELETE", `/api/concepts/${id}`),
  train: (id: string) => req("POST", `/api/concepts/${id}/train`),
  judgment: (id: string, round: number, text: string) => req("POST", `/api/concepts/${id}/rounds/${round}/judgment`, { text }),
  diagnose: (id: string, threshold: number, maxCount: number) => req("POST", `/api/concepts/${id}/diagnose`, { threshold, maxCount }),
  diagnosis: (id: string, text: string) => req("POST", `/api/concepts/${id}/diagnosis`, { text }),
  compare: (id: string, model: string) => req("POST", `/api/concepts/${id}/compare`, { model }),
  compareJudgment: (id: string, i: number, text: string) => req("POST", `/api/concepts/${id}/comparisons/${i}/judgment`, { text }),
};
export const fileUrl = (rel: string) => `/files/${rel}`;
