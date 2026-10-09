import type { ChildrenRecord, ExpandStrategy, ExpansionRecord, IdeaGraph, IdeaRecord, ModelResponse, Selection, Vectors } from "../shared/types";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  generate: (topic: string) => post<ModelResponse<IdeaRecord[]>>("/api/generate", { topic }),
  expand: (graph: IdeaGraph, topic: string, strategy: ExpandStrategy) =>
    post<ModelResponse<ExpansionRecord>>("/api/expand", { graph, topic, strategy }),
  children: (graph: IdeaGraph, selection: Selection, count: number) =>
    post<ModelResponse<ChildrenRecord>>("/api/children", { graph, selection, count }),
  vectors: (selectedText: string, newText: string) => post<ModelResponse<Vectors>>("/api/vectors", { selectedText, newText }),
};
