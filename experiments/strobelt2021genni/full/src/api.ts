import type { Row } from '../shared/dataset.ts';
import type { ConstraintGraph } from '../shared/constraints.ts';
import type { StateId } from '../shared/states.ts';
import type { BeamPath, Generation } from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** [model_1 generate]~ */
export const generate = (input: Row, graph: ConstraintGraph | null, cont?: BeamPath) =>
  post<Generation>('/api/generate', { input, graph, cont });
/** [model_1 generate]~ over a collection */
export const generateBatch = (inputs: Row[], graph: ConstraintGraph | null) =>
  post<Generation[]>('/api/generate-batch', { inputs, graph });
/** [model_2 assign] */
export const assign = (input: Row, text: string) =>
  post<{ tokens: string[]; states: StateId[] }>('/api/assign', { input, text });
