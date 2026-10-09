import type { AppStateSummary, InterpretivePath, KGNode, MetapathStrategy, Prediction, Round } from "../../shared/types.ts";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" }, ...init });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}

export interface GeneInfo { gene: string; pathways: string[]; processes: string[]; diseases: string[]; description: string; descriptionFeatures: number[] }
export interface MetapathWeight { metapath: string; weight: number; excluded: boolean }
export interface MetapathSummary {
  metapath: string; weight: number; excluded: boolean; weightRank: number | null; metapathCount: number; pathCount: number;
  pairsInTop50: number; meanImportance: number; topIntermediates: { node: string; count: number }[];
  topPairs: { geneA: string; geneB: string; score: number; known: boolean; heldOut: boolean }[];
}
export interface EmbeddingPoint { gene: string; x: number; y: number; predictedPairs: number }
export interface GroupResult {
  pairs: { geneA: string; geneB: string; score: number; heldOut: boolean }[];
  groupPaths: InterpretivePath[];
  metapaths: { metapath: string; count: number; importance: number }[];
  sharedNodes: { node: string; weight: number }[];
}

export const api = {
  state: () => req<AppStateSummary>("/api/state"),
  runPipeline: () => req<{ started: boolean }>("/api/pipeline/run", { method: "POST" }),
  nodes: () => req<KGNode[]>("/api/nodes"),
  genes: () => req<GeneInfo[]>("/api/genes"),
  relations: () => req<string[]>("/api/relations"),
  predictions: (v: number) => req<Prediction[]>(`/api/versions/${v}/predictions`),
  paths: (v: number, a: string, b: string) => req<InterpretivePath[]>(`/api/versions/${v}/paths?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  topPaths: (v: number) => req<InterpretivePath[]>(`/api/versions/${v}/top-paths?limit=25`),
  metapaths: (v: number) => req<MetapathWeight[]>(`/api/versions/${v}/metapaths`),
  metapathSummary: (v: number, m: string) => req<MetapathSummary>(`/api/versions/${v}/metapath-summary?metapath=${encodeURIComponent(m)}`),
  embedding: (v: number) => req<EmbeddingPoint[]>(`/api/versions/${v}/embedding`),
  group: (v: number, genes: string[]) => req<GroupResult>(`/api/versions/${v}/group`, { method: "POST", body: JSON.stringify({ genes }) }),
  refine: (strategy: MetapathStrategy, operationNote: string) => req<Round>("/api/refine", { method: "POST", body: JSON.stringify({ strategy, operationNote }) }),
  decide: (id: number, decision: "adopted" | "reverted") => req<Round>(`/api/rounds/${id}/decision`, { method: "POST", body: JSON.stringify({ decision }) }),
};
