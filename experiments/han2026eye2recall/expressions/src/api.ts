import type { GenerateRequest, GenerateResponse } from './types';

/** tool_2 compose + model_1 generate on the server. */
export async function generate(req: GenerateRequest, signal?: AbortSignal): Promise<GenerateResponse> {
  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    signal,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as GenerateResponse;
}
