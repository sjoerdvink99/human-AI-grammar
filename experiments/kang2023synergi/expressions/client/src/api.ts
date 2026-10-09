import type { CitationContext, CitedRef, Clip, JobStatus, Paper, ThreadNode } from "../../shared/types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  loadPaper: (arxiv: string) => req<Paper>(`/api/paper?arxiv=${encodeURIComponent(arxiv)}`),
  startThreads: (clips: Clip[]) => req<JobStatus>("/api/threads", { method: "POST", body: JSON.stringify({ clips }) }),
  job: (id: string) => req<JobStatus>(`/api/jobs/${id}`),
  relabel: (hierarchy: ThreadNode, contexts: Record<string, CitationContext>) =>
    req<ThreadNode>("/api/relabel", { method: "POST", body: JSON.stringify({ hierarchy, contexts }) }),
  openReference: (ref: Pick<CitedRef, "title" | "arxivId" | "authors" | "year">) =>
    req<Paper>("/api/open-reference", { method: "POST", body: JSON.stringify({ ref }) }),
};
