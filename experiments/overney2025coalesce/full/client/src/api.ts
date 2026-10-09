import type { Project } from "../../shared/schemas";

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export type ProjectSummary = { id: string; title: string; guideType: string; updatedAt: string };

export const saveProject = (p: Project) =>
  api<Project>(`/api/projects/${p.id}`, {
    project_context: p.project_context,
    questionnaireHistory: p.questionnaireHistory,
    topics: p.topics,
    topicsEditedByUser: p.topicsEditedByUser,
    topic_assignments: p.topic_assignments,
    assignmentsSignature: p.assignmentsSignature,
  }, "PUT");
