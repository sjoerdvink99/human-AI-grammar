import type { CandidateRow, Dataset, GroupRun, PipelineResult, PoolName, RatioSettings, ReferenceRatio, TuningRound } from "../../shared/types.ts";

async function req<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

export interface Process1Status {
  running: boolean;
  fromCache: boolean;
  steps: { step: string; status: "pending" | "running" | "done" | "error"; detail?: string }[];
  result: PipelineResult | null;
}

export const api = {
  dataset: () => req<Dataset>("/api/dataset"),
  process1: () => req<Process1Status>("/api/process1"),
  runProcess1: () => req<{ started: boolean }>("/api/process1/run", {}),
  pools: (player_id: string, pool_size: number) => req<Record<PoolName, CandidateRow[]>>("/api/pools", { player_id, pool_size }),
  tune: (player_id: string, ratio_settings: RatioSettings, round: number) => req<TuningRound>("/api/tune", { player_id, ratio_settings, round }),
  group: (group: string[], reference_ratios: ReferenceRatio[]) => req<GroupRun>("/api/group/run", { group, reference_ratios }),
};
