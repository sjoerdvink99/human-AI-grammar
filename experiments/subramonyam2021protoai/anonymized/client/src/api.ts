import type { EvaluateJob, EvaluateRequest, EvaluatorTemplate } from "../../shared/types.ts";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

export const api = {
  templates: () => fetch("/api/templates").then((r) => json<EvaluatorTemplate[]>(r)),
  startEvaluation: (req: EvaluateRequest) =>
    fetch("/api/evaluate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) }).then((r) =>
      json<{ id: string }>(r),
    ),
  job: (id: string) => fetch(`/api/evaluate/${id}`).then((r) => json<EvaluateJob>(r)),
};
