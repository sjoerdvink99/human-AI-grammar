import type {
  Criterion, Evaluation, ExperimentSpec, GenerationRequest, JudgeRequest, MetaVerdict, ModelName, SuggestRequest, TextItem,
} from "../shared/types";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  /** model_1 generate */
  generate: (request: GenerationRequest) => post<{ text: string }>("/api/generate", { request }).then((r) => r.text),
  /** model_2 evaluate */
  judge: (request: JudgeRequest, model: ModelName) =>
    post<{ evaluations: Evaluation[] }>("/api/judge", { request, model }).then((r) => r.evaluations),
  /** model_2 generate */
  suggestCriteria: (request: SuggestRequest, model: ModelName) =>
    post<{ criteria: Criterion[] }>("/api/suggest-criteria", { request, model }).then((r) => r.criteria),
  /** model_3 translate */
  featurize: (items: TextItem[]) => post<{ vectors: Record<string, number[]>; dimensions: string[] }>("/api/featurize", { items }),
  /** model_4 evaluate */
  metaJudge: (spec: ExperimentSpec, request: JudgeRequest, evaluations: Evaluation[]) =>
    post<{ verdicts: MetaVerdict[] }>("/api/meta-judge", { spec, request, evaluations }).then((r) => r.verdicts),
};
