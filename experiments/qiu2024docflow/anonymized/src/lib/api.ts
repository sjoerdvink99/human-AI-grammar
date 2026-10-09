import type { EmbedConfig } from "./types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json as T;
}

/** model_1 / model_2 translate: texts -> vectors */
export async function embed(role: "model_1" | "model_2", texts: string[], config: EmbedConfig): Promise<number[][]> {
  if (!texts.length) return [];
  return (await post<{ vectors: number[][] }>("/api/embed", { role, texts, config })).vectors;
}

/** model_2 extract: documents -> one phrase each */
export async function extract(texts: string[], instruction: string, maxWords: number, model: string): Promise<string[]> {
  if (!texts.length) return [];
  return (await post<{ extractions: string[] }>("/api/extract", { texts, instruction, maxWords, model })).extractions;
}
