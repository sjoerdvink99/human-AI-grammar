import type { CatalogModel, Cell } from './types';

export async function fetchCatalog(): Promise<CatalogModel[]> {
  const r = await fetch('/api/catalog');
  if (!r.ok) throw new Error('catalog unavailable');
  return r.json();
}

export interface EvalResult { id: string; outputs: Record<string, Cell>; error?: string }

/** [model evaluate] for one batch of mapped persona rows. */
export async function evaluateBatch(modelId: string, rows: { id: string; inputs: Record<string, string> }[]): Promise<EvalResult[]> {
  const r = await fetch('/api/evaluate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelId, rows }) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? 'evaluation failed');
  return body.rows;
}
