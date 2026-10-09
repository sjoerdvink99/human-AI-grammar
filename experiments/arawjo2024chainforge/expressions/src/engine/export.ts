import Papa from 'papaparse';
import type { ResponseRecord } from '../types';

/** tool translate (process 14): responses* → exported_responses (tabular) */
export function toTable(responses: ResponseRecord[]): { columns: string[]; rows: string[][] } {
  const varNames = [...new Set(responses.flatMap((r) => Object.keys(r.vars)))];
  const metaNames = [...new Set(responses.flatMap((r) => Object.keys(r.metavars)))];
  const evalKeys = new Map<string, string>();
  responses.forEach((r) => Object.entries(r.evals).forEach(([k, e]) => evalKeys.set(k, e.label)));
  const columns = ['model', 'sample', 'prompt', 'response', ...varNames.map((v) => `var:${v}`), ...metaNames.map((m) => `meta:${m}`), ...[...evalKeys.values()].map((l) => `eval:${l}`), 'error'];
  const rows = responses.map((r) => [
    r.model,
    String(r.sampleIndex),
    r.prompt,
    r.text,
    ...varNames.map((v) => r.vars[v] ?? ''),
    ...metaNames.map((m) => r.metavars[m] ?? ''),
    ...[...evalKeys.keys()].map((k) => (r.evals[k]?.value === null || r.evals[k] === undefined ? '' : String(r.evals[k].value))),
    r.error ?? '',
  ]);
  return { columns, rows };
}

export function toCSV(responses: ResponseRecord[]): string {
  const { columns, rows } = toTable(responses);
  return Papa.unparse({ fields: columns, data: rows });
}

export function download(filename: string, content: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
