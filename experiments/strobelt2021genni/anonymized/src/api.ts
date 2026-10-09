// Client for the model endpoints. Each function is one model operation in the design.
import type { Example, GoldExample, Labeling, Refinement, Rule } from "./types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** [model_1 generate]~ — label one example (P1, P5, P6). */
export const labelExample = (b: { example: Example; labels: string[]; rubric?: Rule[]; goldExamples?: GoldExample[] }) =>
  post<Labeling>("/api/label", b);

/** P2 [model_2 assign]. */
export const assignLabel = (b: { example: Example; criterion: string; labels: string[] }) =>
  post<{ label: string; reason: string }>("/api/assign", b);

/** P3 [model_1 generate]~. */
export const refineRule = (b: { example: Example; rubric: Rule[]; path: Rule[]; selected: Rule | null; labels: string[] }) =>
  post<Refinement>("/api/refine", b);
