import { useCallback, useState } from 'react';
import Papa from 'papaparse';
import type { Dataset } from '../../shared/types.ts';

export async function api<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!json.ok) throw new Error(json.error ?? 'Request failed');
  return json.result as T;
}

/** Wraps an async action with loading and error state (for generative `~` steps). */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, run, setError };
}

export function parseCsv(name: string, text: string): Dataset {
  const parsed = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  const [header, ...rows] = parsed.data;
  if (!header || header.length === 0) throw new Error('CSV has no header');
  const columns = header.map((h, i) => h.trim() || `col_${i + 1}`);
  return { name, columns, rows: rows.map((r) => columns.map((_, i) => r[i] ?? null)) };
}

export async function loadSample(): Promise<Dataset> {
  const text = await (await fetch('/api/sample')).text();
  return parseCsv('sample_sales.csv', text);
}

/** Schema line appended to r1 so the model knows the dataset columns. */
export function schemaLine(ds: Dataset): string {
  const types = ds.columns.map((c, i) => {
    const vals = ds.rows.slice(0, 50).map((r) => r[i]).filter((v) => v !== null && v !== '');
    const numeric = vals.length > 0 && vals.every((v) => !isNaN(Number(v)));
    return `${c} (${numeric ? 'number' : 'text'}, e.g. ${vals[0] ?? '—'})`;
  });
  return `Dataset "${ds.name}" (table \`data\`, ${ds.rows.length} rows) columns: ${types.join('; ')}`;
}
