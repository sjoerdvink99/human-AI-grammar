// Client for the model endpoints. Each function corresponds to one model operation in the design.

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Process 1 [model generate]~ */
export const draftText = (b: { prompt: string; before: string; after: string }) =>
  post<{ text: string }>('/api/draft', b).then((r) => r.text);

/** Processes 5 and 6 [model modify]~ */
export const modifyText = (b: { text: string; instruction: string; before: string; after: string }) =>
  post<{ text: string }>('/api/modify', b).then((r) => r.text);

/** Process 5 [model generate]~ (label) */
export const labelInstruction = (instruction: string) =>
  post<{ label: string }>('/api/label', { instruction }).then((r) => r.label);
