import Papa from 'papaparse';
import type { Column, Dataset, Row, ViewSpec } from '../types';

/** Parse an uploaded CSV into data_1; infer each column type (numeric if ≥90% of non-empty values parse). */
export function parseCsv(text: string, name: string): Dataset {
  const res = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: true });
  const fields = (res.meta.fields || []).filter(Boolean);
  const raw = res.data.slice(0, 5000);
  const columns: Column[] = fields.map((f) => {
    const vals = raw.map((r) => r[f]).filter((v) => v !== undefined && v !== '');
    const numeric = vals.filter((v) => Number.isFinite(Number(v))).length;
    return { name: f, type: vals.length && numeric / vals.length >= 0.9 ? 'numeric' : 'categorical' };
  });
  const rows: Row[] = raw.map((r) => {
    const o: Row = {};
    for (const c of columns) {
      const v = r[c.name];
      o[c.name] = v === undefined || v === '' ? null : c.type === 'numeric' ? Number(v) : String(v);
    }
    return o;
  });
  return { name, description: `Uploaded file ${name} (${rows.length} rows)`, columns, rows };
}

/** Default views_1 for a dataset: a deterministic set of up to four coordinated views. */
export function defaultViews(data: Dataset): ViewSpec[] {
  const num = data.columns.filter((c) => c.type === 'numeric').map((c) => c.name);
  const cat = data.columns
    .filter((c) => c.type === 'categorical')
    .filter((c) => new Set(data.rows.map((r) => r[c.name])).size <= 30)
    .map((c) => c.name);
  const views: ViewSpec[] = [];
  if (num.length >= 2) {
    const y = num[num.length - 1];
    views.push({ id: 'view-1', type: 'scatter', x: num[0], y, title: `${y} vs ${num[0]}` });
  }
  if (cat[0]) views.push({ id: `view-${views.length + 1}`, type: 'bar', x: cat[0], title: `Count by ${cat[0]}` });
  const distinct = (f: string) => new Set(data.rows.map((r) => r[f])).size;
  const histFields = num.slice(1, -1).sort((a, b) => distinct(b) - distinct(a)).concat(num.length === 1 ? num : []);
  for (const f of histFields.slice(0, 4 - views.length - (cat[1] ? 1 : 0))) {
    views.push({ id: `view-${views.length + 1}`, type: 'histogram', x: f, title: `Distribution of ${f}` });
  }
  if (cat[1] && views.length < 4) views.push({ id: `view-${views.length + 1}`, type: 'bar', x: cat[1], title: `Count by ${cat[1]}` });
  return views.slice(0, 4);
}
