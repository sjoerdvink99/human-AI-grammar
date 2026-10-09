import type { Heightfield, HeightfieldRequest, TrainingPair, VaeWeights } from "../../shared/types.ts";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  modifiedVae: () => fetch("/api/modified-vae").then((r) => json<{ spec: string }>(r)),
  weights: () => fetch("/api/weights").then((r) => json<{ weights: VaeWeights | null }>(r)),
  trainingSet: () => fetch("/api/training-set").then((r) => json<{ pairs: { name: string; texture: string; height: string }[] }>(r)),
  train: (modifiedVae: string, pairs: TrainingPair[], epochs: number) =>
    fetch("/api/train", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modifiedVae, pairs, epochs }) }).then((r) => json<{ weights: VaeWeights }>(r)),
  heightfield: (req: HeightfieldRequest) =>
    fetch("/api/heightfield", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) }).then((r) => json<{ heightfield: Heightfield }>(r)),
};
