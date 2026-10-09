// Client for model operations. Each op corresponds to one [model op] in the design (see server/index.ts).
export type ModelOp =
  | 'generate' | 'sketch2image' | 'reference' | 'segment' | 'inpaint' | 'outpaint'
  | 'variation' | 'restyle' | 'tosketch' | 'contours' | 'semantic' | 'depth' | 'sky';

export async function runModel<T = { svg: string }>(op: ModelOp, body: unknown): Promise<T> {
  const res = await fetch(`/api/model/${op}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}
