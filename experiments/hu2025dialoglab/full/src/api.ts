import type { ConversationDesign, SavedRun } from './types';
import type { ModelPort } from './simulation/orchestrator';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  listDesigns: () => fetch('/api/designs').then((r) => json<ConversationDesign[]>(r)),
  saveDesign: (d: ConversationDesign) =>
    fetch(`/api/designs/${d.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }).then((r) =>
      json<ConversationDesign>(r),
    ),
  listRuns: () => fetch('/api/runs').then((r) => json<SavedRun[]>(r)),
  saveRun: (run: SavedRun) =>
    fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(run) }).then((r) => json<SavedRun>(r)),
  deleteRun: (id: string) => fetch(`/api/runs/${id}`, { method: 'DELETE' }).then((r) => json(r)),
  model: <T = string>(op: string, prompt: string, speakerName?: string) =>
    fetch(`/api/model/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, speakerName }) })
      .then((r) => json<{ output: T }>(r))
      .then((b) => b.output),
};

export const httpModel: ModelPort = {
  text: (op, prompt, speakerName) => api.model<string>(op, prompt, speakerName),
  candidates: (prompt) => api.model<string[]>('candidate_messages', prompt),
};
