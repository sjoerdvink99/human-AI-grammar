import type {
  DetectedObject,
  Intent,
  KnowledgeRecord,
  Modification,
  Plan,
  Point,
  QueryVector,
  Referent,
  Retrieval,
  StepSelection,
  Verdict,
} from '../../shared/types.ts';

async function post<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  getKnowledge: async (): Promise<KnowledgeRecord[]> => (await fetch('/api/knowledge')).json(),
  putKnowledge: async (records: unknown): Promise<KnowledgeRecord[]> => {
    const res = await fetch('/api/knowledge', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(records),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  },
  extractObjects: (b: { frame: string; points: Point[]; utterance: { durationMs: number } | null }) =>
    post<DetectedObject[]>('extract-objects', b),
  extractIntent: (b: { frame: string; objects: DetectedObject[]; transcript: string; referent: Referent }) =>
    post<Intent>('extract-intent', b),
  embed: (intent: Intent) => post<QueryVector>('embed', { intent }),
  match: (queryVector: QueryVector) => post<Retrieval>('match', { queryVector }),
  compose: (intent: Intent, retrieved: Retrieval, progress: string | null) =>
    post<Plan>('compose', { intent, retrieved, progress }),
  selectStep: (plan: Plan) => post<{ plan: Plan; selection: StepSelection }>('select-step', { plan }),
  guidance: (plan: Plan, selection: StepSelection) => post<{ guidance: string }>('guidance', { plan, selection }),
  speech: (text: string) => post<{ dataUrl: string | null; engine: string }>('speech', { text }),
  evaluate: (b: { plan: Plan; overlay: string; guidanceSpoken: string; attempt: { frame: string; note: string } }) =>
    post<Verdict>('evaluate', b),
  modify: (b: { plan: Plan; attempt: { note: string }; verdict: Verdict }) => post<Modification>('modify', b),
};
