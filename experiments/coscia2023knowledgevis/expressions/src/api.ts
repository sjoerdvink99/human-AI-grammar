import type { ModelChoice, PredictionRow, Prompt } from "./types";

export async function predict(prompts: Prompt[], model: ModelChoice, topK: number): Promise<{ predictions: PredictionRow[]; ms: number }> {
  const res = await fetch("/api/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompts: prompts.map(({ id, text, template, value }) => ({ id, text, template, value })), model, topK }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}
