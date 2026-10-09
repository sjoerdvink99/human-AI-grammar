import type { Params, TrainRequest, TranslateRequest } from "../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** [model train] */
export const trainModel = (req: TrainRequest) => post<{ params: Params }>("/api/train", req).then((r) => r.params);
/** [model translate] */
export const translateModel = (req: TranslateRequest) => post<{ svg: string; warning?: string }>("/api/translate", req);
