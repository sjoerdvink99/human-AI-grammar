import type { AppAssignment, AppRecommendation, InteractionLog, LayoutConstraints, Zone } from "../../shared/types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  logs: async (): Promise<InteractionLog[]> => (await fetch("/api/logs")).json(),
  resetLogs: () => post<InteractionLog[]>("/api/logs/reset", {}),
  log: (entries: Omit<InteractionLog, "timestamp">[]) =>
    post("/api/logs", entries.map((e) => ({ ...e, timestamp: new Date().toISOString() }))).catch(() => undefined),
  recommendApps: (goal: string, zones: Zone[], constraints: LayoutConstraints) =>
    post<{ recommendations: AppRecommendation[] }>("/api/recommend-apps", { goal, zones, constraints }).then((r) => r.recommendations),
  assign: (assignmentPrompt: string, zones: Zone[], recommendations: AppRecommendation[]) =>
    post<{ assignments: AppAssignment[] }>("/api/assign", { assignmentPrompt, zones, recommendations }).then((r) => r.assignments),
};
