import type { EvaluationCriterion, GeneratedImage, GenerationSettings, Run } from "../../shared/types";

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}

export interface RunSummary {
  id: string; round: number; prompt: string; status: Run["status"]; createdAt: string;
  generationSettings: GenerationSettings; generatedImages: GeneratedImage[];
}

export const api = {
  status: () => fetch("/api/status").then((r) => json<{ provider: string; models: Record<string, string>; dbEmbeddings: { done: number; total: number; error: string } }>(r)),
  idf: () => fetch("/api/idf").then((r) => json<[string, number][]>(r)),
  runs: () => fetch("/api/runs").then((r) => json<RunSummary[]>(r)),
  run: (id: string) => fetch(`/api/runs/${id}`).then((r) => json<Run>(r)),
  startRun: (prompt: string, generationSettings: GenerationSettings) =>
    fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, generationSettings }) }).then((r) => json<Run>(r)),
  regenerate: (runId: string, imageId: string) =>
    fetch(`/api/runs/${runId}/images/${imageId}/regenerate`, { method: "POST" }).then((r) => json<Run>(r)),
  evaluate: (runId: string, positive: string, negative: string | null) =>
    fetch(`/api/runs/${runId}/evaluate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ positive, negative }) }).then((r) => json<EvaluationCriterion>(r)),
};
