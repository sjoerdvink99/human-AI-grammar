// Client for the model endpoints. Each function corresponds to one or two `[model …]~` steps.
import type { Code, GraphContextNode, WidgetSpec } from './lib/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

type Source = { id: string; label: string; code: Code };

export const api = {
  modify: (code: Code, instruction: string) => post<{ code: Code }>('/api/modify', { code, instruction }),
  suggest: (code: Code, instruction: string) => post<{ suggestions: string[] }>('/api/suggest', { code, instruction }),
  widgets: (code: Code, instruction: string, graph: GraphContextNode[]) =>
    post<{ widgets: WidgetSpec[]; template: Code }>('/api/widgets', { code, instruction, graph }),
  blend: (codes: Source[], graph: GraphContextNode[]) => post<{ instruction: string; code: Code }>('/api/blend', { codes, graph }),
  extract: (code: Code, instruction: string) => post<{ code: Code }>('/api/extract', { code, instruction }),
  compare: (codes: Source[]) => post<{ summary: string; points: { text: string; nodeIds: string[] }[] }>('/api/compare', { codes }),
};
