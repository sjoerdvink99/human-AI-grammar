import type { GenerationConfig, PromptRow, RunState, Vector } from "./shared/types";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

export const getDatabase = () => fetch("/api/database").then((r) => json<PromptRow[]>(r));

export const startRun = (prompt: string, config: GenerationConfig, database: PromptRow[]) =>
  fetch("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, config, database }),
  }).then((r) => json<{ id: string }>(r));

export const getRun = (id: string) => fetch(`/api/runs/${id}`).then((r) => json<RunState>(r));

export const embedCriteria = (criteria: string[]) =>
  fetch("/api/criteria", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ criteria }),
  }).then((r) => json<{ queries: string[]; vectors: Vector[] }>(r));

export const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
