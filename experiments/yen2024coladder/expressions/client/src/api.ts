// Thin client for the backend. Every model step is a POST to the server, which calls callModel().
import type { Correspondence, DatasetInfo, ExecutionResult, PromptTree, StepMapping } from "../../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  datasets: async (): Promise<string[]> => (await (await fetch("/api/datasets")).json()).datasets,
  describe: async (name: string): Promise<DatasetInfo> => {
    const r = await fetch(`/api/datasets/${encodeURIComponent(name)}`);
    if (!r.ok) throw new Error("dataset not found");
    return r.json();
  },
  upload: (name: string, csv: string) => post<DatasetInfo>("/api/datasets", { name, csv }),
  generate: (generationPrompt: string) => post<{ code: string }>("/api/generate", { generationPrompt }),
  decompose: (promptTree: PromptTree, code: string) =>
    post<{ stepMappings: StepMapping[] }>("/api/decompose", { promptTree, code }),
  completion: (promptTree: PromptTree, code: string, nodeId: string) =>
    post<{ completion: string }>("/api/completion", { promptTree, code, nodeId }),
  modify: (previousTree: PromptTree, promptTree: PromptTree, code: string) =>
    post<{ code: string }>("/api/modify", { previousTree, promptTree, code }),
  recommend: (promptTree: PromptTree, code: string) =>
    post<{ recommendations: string[] }>("/api/recommend", { promptTree, code }),
  match: (promptTree: PromptTree, code: string, nodeId: string, phrase: string) =>
    post<{ correspondences: Correspondence[] }>("/api/match", { promptTree, code, nodeId, phrase }),
  execute: (code: string, dataset: string) => post<ExecutionResult>("/api/execute", { code, dataset }),
};
