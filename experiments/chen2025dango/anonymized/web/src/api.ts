import type { Evaluation, Intermediate, OutputSpec, Plan, Question, Table } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

type TaskState = { tables: Table[]; outputSpecs: OutputSpec[]; task: string; context: string };

export const api = {
  questions: (s: TaskState) => post<{ questions: Question[] }>('/api/p2/questions', s),
  refine: (s: TaskState) => post<{ refinedTask: string }>('/api/p3/refine', s),
  plan: (b: { tables: Table[]; refinedTask: string }) => post<{ plan: Plan }>('/api/p3/plan', b),
  code: (b: { tables: Table[]; refinedTask: string; plan: Plan }) => post<{ code: string }>('/api/p3/code', b),
  evaluate: (b: { tables: Table[]; code: string }) => post<{ evaluation: Evaluation }>('/api/evaluate', b),
  repair: (b: { tables: Table[]; code: string; evaluation: Evaluation }) =>
    post<{ code: string; evaluation: Evaluation; repairs: { code: string; evaluation: Evaluation }[] }>('/api/p4/repair', b),
  codeFromExplanation: (b: { tables: Table[]; code: string; explanation: string }) => post<{ code: string }>('/api/p5/code-from-explanation', b),
  edit: (b: { tables: Table[]; code: string; explanation: string; instruction: string }) => post<{ code: string }>('/api/p6/edit', b),
  run: (b: { tables: Table[]; code: string }) => post<{ tracedCode: string; intermediates: Intermediate[]; error: string | null }>('/api/p7/run', b),
};
