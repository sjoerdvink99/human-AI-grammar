import type { Candidate, CandidateChoice, LayoutPlan, RoomSpec } from "../shared/types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

/** [model select] — r2 + r7 + r4 + r5 -> r8 + r9 */
export const requestSelection = (request: string, room: RoomSpec, candidates: Candidate[]) =>
  post<{ choices: CandidateChoice[] }>("/api/select", { request, room, candidates }).then((r) => r.choices);

/** [model assign] — r11 -> r12 */
export const requestLayout = (prompt: string, candidateIds: string[]) =>
  post<{ plan: LayoutPlan }>("/api/assign", { prompt, candidateIds }).then((r) => r.plan);
