import type { ModelSteps } from "./pipeline/process2";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || json.error) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.result as T;
}

/** Model steps of process 2, served by the backend (which calls the provider). */
export const serverModel: ModelSteps = {
  gnnTitle: (input) => post("/api/gnn-title", input),
  t5Title: (input) => post("/api/t5-title", input),
  bullets: (input) => post("/api/bullets", input),
};
