// r7 project file: tool_5 decompose (process 3) and the save counterpart.
import Papa from 'papaparse';
import type { ChartSpec, Dataset, ProjectFile } from '../../../shared/types';

/** Process 3 — tool_5 decompose: r7 -> r1 + r4_1 */
export function decomposeProject(text: string): { dataset: Dataset; spec: ChartSpec } {
  const obj = JSON.parse(text) as Partial<ProjectFile>;
  if (obj.format !== 'system-x-project') throw new Error('Not a System X project file');
  const d = obj.dataset;
  if (!d || !Array.isArray(d.rows) || !Array.isArray(d.columns)) throw new Error('Project has no dataset');
  if (!obj.spec || typeof obj.spec !== 'object') throw new Error('Project has no chart specification');
  return { dataset: d as Dataset, spec: obj.spec };
}

export function saveProject(dataset: Dataset, spec: ChartSpec): void {
  const file: ProjectFile = { format: 'system-x-project', version: 1, dataset, spec };
  const blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${dataset.name.replace(/\.[a-z]+$/i, '')}.sysx.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Parses an uploaded CSV or JSON file into r1. */
export function parseDataFile(name: string, text: string): Dataset {
  if (/\.json$/i.test(name)) {
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length) throw new Error('JSON must be a non-empty array of objects');
    const columns = [...new Set(rows.flatMap((r: object) => Object.keys(r)))];
    return { name, columns, rows };
  }
  const res = Papa.parse<Record<string, unknown>>(text.trim(), { header: true, dynamicTyping: true, skipEmptyLines: true });
  if (!res.data.length) throw new Error('CSV has no rows');
  return { name, columns: res.meta.fields ?? Object.keys(res.data[0]), rows: res.data };
}
