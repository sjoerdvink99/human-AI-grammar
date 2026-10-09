// Client for tool_2 (scheduler) and the results of tool_3 (simulation).
import type { JobCommand, JobRecord, JobState, RunResult, RunResultWire, ScenarioSpec, WorkflowGraph } from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

/** tool_2 delegate */
export const delegateJobs = (spec: ScenarioSpec, workflow: WorkflowGraph) =>
  post<{ jobs: JobRecord[] }>('/api/delegate', { spec, workflow }).then((r) => r.jobs);

/** tool_2 execute */
export const executeJobCommand = (jobIds: string[], command: JobCommand) =>
  post<{ states: JobState[] }>('/api/command', { jobIds, command }).then((r) => r.states);

export const fetchJobStates = () => fetch('/api/jobs').then((r) => r.json() as Promise<{ jobs: JobState[] }>).then((r) => r.jobs);

export async function fetchResult(jobId: string): Promise<RunResult> {
  const res = await fetch(`/api/results/${encodeURIComponent(jobId)}`);
  if (!res.ok) throw new Error('result not available');
  const w = (await res.json()) as RunResultWire;
  const bin = atob(w.frames);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const frames = new Float32Array(bytes.buffer);
  if (frames.length !== w.frameCount * w.N * w.N) throw new Error('corrupt result frames');
  return { ...w, frames };
}
