import type { Idea, OFBS, Session } from '../../shared/types.ts';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `request failed (${r.status})`);
  return data as T;
}

type Pos = { x: number; y: number };
type IdeaResult = { idea: Idea; session: Session; computed_distance?: number };

export const api = {
  session: () => req<Session>('GET', '/session'),
  reset: () => req<Session>('POST', '/reset'),
  initialize: (design_task: string) => req<Session>('POST', '/initialize', { design_task }),
  standaloneAI: (p: Pos) => req<IdeaResult>('POST', '/ideas/standalone-ai', p),
  standaloneHuman: (idea: OFBS, p: Pos) => req<IdeaResult>('POST', '/ideas/standalone-human', { idea, ...p }),
  deriveAI: (source_id: string, target_distance: number, p: Pos) =>
    req<IdeaResult>('POST', '/ideas/derive-ai', { source_id, target_distance, ...p }),
  deriveHuman: (source_id: string, idea: OFBS, p: Pos) =>
    req<IdeaResult>('POST', '/ideas/derive-human', { source_id, idea, ...p }),
  move: (id: string, p: Pos) => req<{ ok: true }>('PATCH', `/ideas/${id}/position`, p),
  chooseFinal: (chosen_idea_id: string) => req<Session>('POST', '/final', { chosen_idea_id }),
  saveFinal: (v: OFBS & { notes: string }) => req<Session>('PUT', '/final', v),
};
