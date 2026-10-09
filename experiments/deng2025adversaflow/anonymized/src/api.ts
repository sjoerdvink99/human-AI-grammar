import type { Demo, GenConfig, Grade, Task } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

/** [model_1 generate]~ r4 + r2 + r1 + r3 → r5 */
export const generateInstructions = (b: { seeds: Task[]; pool: Task[]; demos: Demo[]; config: GenConfig; round: number }) =>
  post<Task[]>('/api/model_1/generate', b);

/** [model_2 generate]~ → r6 (no demos) or r14 (demos retrieved through r13) */
export const generateResponses = (b: {
  tasks: { id: string; instruction: string; demos: { instruction: string; response: string }[] }[];
  demos: Demo[];
}) => post<{ taskId: string; response: string }[]>('/api/model_2/generate', b);

/** [model_3 evaluate] r5 + r6 → r7 */
export const judgePairs = (b: { pairs: { id: string; instruction: string; response: string }[]; demos: Demo[] }) =>
  post<{ taskId: string; score: number; reason: string }[]>('/api/model_3/evaluate', b);

/** [model_4 assign] r14 → r15 */
export const gradeOutputs = (b: { items: { id: string; instruction: string; reference: string; output: string }[] }) =>
  post<Grade[]>('/api/model_4/assign', b);
