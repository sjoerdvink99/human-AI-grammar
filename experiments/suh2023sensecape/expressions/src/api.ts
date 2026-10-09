// Client side of the model steps. The server composes prompts, calls the provider, validates output.
export type ModelOp =
  | 'answer' | 'followup' | 'explain' | 'explainExtracted' | 'questions' | 'subtopics'
  | 'lineSummaries' | 'summary' | 'keywords' | 'canvasTopic' | 'hierarchySubtopic';

export async function runModel<T>(op: ModelOp, input: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/model/${op}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error('Cannot reach the server. Is `npm run dev` running?');
  }
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body as T;
}
