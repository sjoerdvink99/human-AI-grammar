// Thin client for the model endpoints (server/operations.ts).
async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

export const api = {
  generateImage: (b: { prompt: string; model: string; index: number; total: number }) => post<{ svg: string }>('generate-image', b),
  extractSceneGraph: (b: unknown) => post<import('../shared/types').ImageSceneGraph>('extract-scene-graph', b),
  assignLabels: (b: unknown) => post<{ labels: Record<string, string> }>('assign-labels', b),
  suggestTopics: (b: unknown) => post<{ topics: string[] }>('suggest-topics', b),
  suggestCriteria: (b: unknown) => post<{ suggestions: Omit<import('../shared/types').CriterionSuggestion, 'id'>[] }>('suggest-criteria', b),
  evaluateSuggestions: (b: unknown) => post<{ ratings: Record<string, { confidence: number; reason: string }> }>('evaluate-suggestions', b),
  suggestPrompts: (b: unknown) => post<{ prompts: string[] }>('suggest-prompts', b),
  completeNote: (b: unknown) => post<{ completion: string }>('complete-note', b),
};
