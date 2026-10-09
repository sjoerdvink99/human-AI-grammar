import type { Category, Checkpoint, TrainingConfig, WorkspaceState } from "../shared/types";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `${r.status} ${r.statusText}`);
  return data as T;
}

export const api = {
  state: () => req<WorkspaceState>("GET", "/api/state"),
  saveConfig: (c: Omit<TrainingConfig, "version" | "createdAt" | "note">) => req<TrainingConfig>("PUT", "/api/config", c),
  run: () => req("POST", "/api/run"),
  stop: () => req("POST", "/api/stop"),
  reset: () => req("POST", "/api/reset"),
  setSampling: (samplingRates: Partial<Record<Category, number>>) => req<TrainingConfig>("POST", "/api/config/sampling", { samplingRates }),
  expandSeeds: (promptIds: string[]) => req<{ added: unknown[] }>("POST", "/api/seeds/expand", { promptIds }),
  correctTarget: (promptId: string, correctedResponse: string) => req<Checkpoint>("POST", "/api/target/correct", { promptId, correctedResponse }),
  exportCheckpoint: (id: string) => req<{ file: string; exported: unknown }>("POST", `/api/checkpoints/${id}/export`),
};
