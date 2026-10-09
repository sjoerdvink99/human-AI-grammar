// tool_1 extract: r1 (dataset) -> r2_1 (data profile)
import type { Dataset, DataSummary, FieldProfile } from '../../shared/types.js';

const DATE_RE = /^\d{4}-\d{1,2}-\d{1,2}([T ][\d:.]+Z?)?$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/;

function isNumberLike(v: unknown): boolean {
  return typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v));
}

export function profileDataset(data: Dataset): DataSummary {
  const fields: FieldProfile[] = data.columns.map((name) => {
    const values = data.rows.map((r) => r[name]);
    const present = values.filter((v) => v !== null && v !== undefined && v !== '');
    const unique = new Set(present.map((v) => String(v)));
    const samples = [...unique].slice(0, 5);
    let dtype: FieldProfile['dtype'] = 'string';
    if (present.length && present.every((v) => typeof v === 'boolean')) dtype = 'boolean';
    else if (present.length && present.every(isNumberLike)) dtype = 'number';
    else if (present.length && present.every((v) => typeof v === 'string' && DATE_RE.test(v.trim()) && !isNaN(Date.parse(v))))
      dtype = 'date';

    const base: FieldProfile = {
      name,
      dtype,
      type: dtype === 'number' ? 'quantitative' : dtype === 'date' ? 'temporal' : 'nominal',
      missing: values.length - present.length,
      unique: unique.size,
      samples,
    };
    if (dtype === 'number') {
      const nums = present.map(Number);
      base.min = Math.min(...nums);
      base.max = Math.max(...nums);
      base.mean = +(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(4);
      // low-cardinality integers (e.g. year, rating) are often better treated as ordinal
      if (unique.size <= 12 && nums.every(Number.isInteger) && unique.size < present.length / 2) base.type = 'ordinal';
    } else if (dtype === 'date') {
      const sorted = present.map(String).sort();
      base.min = sorted[0];
      base.max = sorted[sorted.length - 1];
    }
    return base;
  });
  return { name: data.name, rowCount: data.rows.length, fields, enriched: false };
}
