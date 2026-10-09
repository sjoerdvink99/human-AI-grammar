import type { ModelOp, Project } from './shared/types.ts';

/** Number of candidates requested for every generative (~) step. */
export const N_CANDIDATES = 3;

export async function runModelOp(op: ModelOp, variant: number, input: Record<string, unknown>): Promise<string> {
  const res = await fetch('/api/op', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, variant, input }),
  });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body.svg as string;
}

export async function loadProject(): Promise<Project> {
  const res = await fetch('/api/project');
  return res.json();
}

export async function saveProject(p: Project): Promise<void> {
  await fetch('/api/project', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
}
