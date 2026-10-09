import type { EditOptions, Region, Session } from "./types";

async function req(path: string, body?: unknown): Promise<Session> {
  const r = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j;
}

export const api = {
  start: (referenceImage: string, prompt: string, count: number) => req("/api/sessions", { referenceImage, prompt, count }),
  get: (id: string) => req(`/api/sessions/${id}`),
  edit: (id: string, body: { selectedIds: string[]; regions: Record<string, Region[]>; instruction: string; options: EditOptions }) =>
    req(`/api/sessions/${id}/edit`, body),
  verdict: (id: string, verdict: "accept" | "reject") => req(`/api/sessions/${id}/verdict`, { verdict }),
  editAgain: (id: string) => req(`/api/sessions/${id}/edit-again`, {}),
  layout: (id: string) => req(`/api/sessions/${id}/layout`, {}),
};

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
