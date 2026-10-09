import type { ExtractResult, Relation } from "../shared/types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** process 1: [model_1 extract] */
export const extract = (r1: string) => post<ExtractResult>("/api/extract", { r1 });

/** process 3: [model_2 assign] */
export const assign = (body: { r1: string; source: string; target: string; referenceRelation?: string }) =>
  post<{ labels: Relation[]; rationale: string }>("/api/assign", body);
