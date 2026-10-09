// Client calls to the model steps on the server.
import type { Dataset, Predictions, Round, View, ViewModel, ViewScore, ViewSpec } from "../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  trainViewModel: (b: { spec: ViewSpec; views: View[]; history: Round[]; datasetSummary: { rows: number; labelled: number; classes: string[] } }) =>
    post<ViewModel>("/api/view-model/train", b),
  evaluateViews: (b: { spec: ViewSpec; views: View[]; viewModel: ViewModel }) => post<ViewScore[]>("/api/view-model/evaluate", b),
  trainClassifier: (b: { dataset: Dataset; previous: Predictions | null }) =>
    post<Predictions & { missing: number }>("/api/classifier/train", b),
};
