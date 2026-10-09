import type { Editable, Experiment, ExperimentSettings, GroundTruth, RevisionSuggestion, Run, Workspace } from '../../shared/types';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export const api = {
  workspace: () => request<Workspace>('GET', '/api/workspace'),
  reset: () => request<Workspace>('POST', '/api/workspace/reset'),
  saveEditable: (e: Editable) => request('PUT', '/api/editable', e),
  uploadDataset: (filename: string, content: string) => request('POST', '/api/dataset', { filename, content }),
  loadExampleDataset: () => request('POST', '/api/dataset/example'),
  sampleDiverse: (count: number) => request<{ sampledInputIds: string[] }>('POST', '/api/dataset/sample-diverse', { count }),
  reviewCriteria: () => request<{ suggestions: RevisionSuggestion[] }>('POST', '/api/criteria/review'),
  startRun: () => request<Run>('POST', '/api/runs'),
  uploadOutputs: (filename: string, content: string) => request<Run>('POST', '/api/uploads', { filename, content }),
  setValidationSamples: (selection: { runId: string; inputId: string }[]) => request('PUT', '/api/validation/samples', { selection }),
  setGroundTruth: (groundTruth: GroundTruth) => request('PUT', '/api/validation/ground-truth', { groundTruth }),
  runValidation: () => request('POST', '/api/validation/run'),
  startExperiment: (settings: ExperimentSettings) => request<Experiment>('POST', '/api/experiments', settings),
};

export function readFile(file: File): Promise<string> {
  return file.text();
}
