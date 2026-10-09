import type { ChatMessage, LLMSpec } from '../types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json as T;
}

/** [model_1 generate]~ */
export const generate = (llm: LLMSpec, prompt: string, history: ChatMessage[]) =>
  post<{ text: string }>('/api/generate', { model: llm.model, system: llm.system, temperature: llm.temperature, prompt, history }).then((r) => r.text);

/** [model_2 evaluate] */
export const score = (llm: LLMSpec, criteria: string, response: string) =>
  post<{ score: number | null; raw: string }>('/api/score', { model: llm.model, system: llm.system, criteria, response });

/** [model_2 extract] */
export const extract = (llm: LLMSpec, instruction: string, response: string) =>
  post<{ value: number | null; raw: string }>('/api/extract', { model: llm.model, system: llm.system, instruction, response });

/** [tool execute] */
export const execute = (language: 'javascript' | 'python', code: string, items: unknown[]) =>
  post<{ results: { value: number | null; error?: string }[] }>('/api/execute', { language, code, items });

/** Run async tasks with limited parallelism, reporting progress. */
export async function pool<T>(tasks: (() => Promise<T>)[], size: number, onDone: (n: number) => void): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let i = 0, done = 0;
  const worker = async () => {
    while (i < tasks.length) {
      const k = i++;
      out[k] = await tasks[k]();
      onDone(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, tasks.length) }, worker));
  return out;
}
