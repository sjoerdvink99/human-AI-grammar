// Deterministic [tool] steps of process 3.
import type { Cell, Condition, ErrorTag, ModelData, Prototype, ProtoComponent, Row, Table } from './types';

export const LOW_CONFIDENCE = 0.6;

export function isEmpty(v: Cell | undefined): boolean {
  return v === undefined || v === null || String(v).trim() === '';
}

export function resolveBinding(c: ProtoComponent, row: Row | undefined): string {
  if (c.binding.type === 'static') return c.binding.text;
  const v = row?.[c.binding.field];
  return isEmpty(v) ? '' : String(v);
}

/** Rough capacity of a component box in characters, used to detect overflow. */
export function capacity(c: ProtoComponent): number {
  const pad = c.kind === 'button' || c.kind === 'badge' ? 12 : 4;
  const charsPerLine = Math.max(1, Math.floor((c.w - pad) / (c.fontSize * 0.55)));
  const lines = c.kind === 'badge' || c.kind === 'button' ? 1 : Math.max(1, Math.floor((c.h - 4) / (c.fontSize * 1.3)));
  return charsPerLine * lines;
}

/**
 * [tool assign]: model_data + prototype (+ previews) -> error_tags.
 * Compares model outputs with desired_outputs (process 4) and checks the prototype for
 * low confidence, empty outputs, overflowing text and model errors.
 */
export function assignErrorTags(data: ModelData, prototype: Prototype, desired: Table): ErrorTag[] {
  const tags: ErrorTag[] = [];
  const desiredById = new Map(desired.rows.map((r) => [r.id, r]));
  const desiredCols = desired.columns.filter((c) => c !== 'id' && c !== 'name');
  for (const row of data.rows) {
    if (data.rowErrors[row.id]) tags.push({ rowId: row.id, tag: 'model_error', field: '', detail: data.rowErrors[row.id] });
    const want = desiredById.get(row.id);
    for (const col of desiredCols) {
      if (!data.columns.includes(col) || !want || isEmpty(want[col])) continue;
      const got = String(row[col] ?? '').trim().toLowerCase();
      const exp = String(want[col]).trim().toLowerCase();
      const ok = data.outputColumns.includes(col) && typeof row[col] === 'number' ? Math.abs(Number(row[col]) - Number(want[col])) < 0.1 : got === exp || (exp.length > 3 && got.includes(exp));
      if (!ok) tags.push({ rowId: row.id, tag: 'mismatch', field: col, detail: `got "${row[col] ?? ''}", wanted "${want[col]}"` });
    }
    for (const col of data.outputColumns) {
      if (/confidence|score|probability/i.test(col) && !isEmpty(row[col]) && Number(row[col]) < LOW_CONFIDENCE) {
        tags.push({ rowId: row.id, tag: 'low_confidence', field: col, detail: `${col} = ${row[col]}` });
      }
    }
    for (const c of prototype.components) {
      if (c.binding.type !== 'field') continue;
      const text = resolveBinding(c, row);
      if (!text) {
        if (!c.hideWhenEmpty) tags.push({ rowId: row.id, tag: 'empty_output', field: c.binding.field, detail: `${c.binding.field} is empty in a ${c.kind}` });
      } else if (c.kind !== 'bar' && text.length > capacity(c)) {
        tags.push({ rowId: row.id, tag: 'overflow', field: c.binding.field, detail: `${text.length} chars in a ${c.kind} that fits ~${capacity(c)}` });
      }
    }
  }
  return tags;
}

/** Does a condition hold for a row? */
export function conditionHolds(cond: Condition, row: Row, rowTags: ErrorTag[]): boolean {
  const v = row[cond.field];
  const s = String(v ?? '').toLowerCase();
  const t = cond.value.toLowerCase();
  const n = Number(v);
  const m = Number(cond.value);
  switch (cond.op) {
    case '<': return !isEmpty(v) && n < m;
    case '<=': return !isEmpty(v) && n <= m;
    case '>': return !isEmpty(v) && n > m;
    case '>=': return !isEmpty(v) && n >= m;
    case '=': return s === t;
    case '!=': return s !== t;
    case 'contains': return s.includes(t);
    case 'is empty': return isEmpty(v);
    case 'is not empty': return !isEmpty(v);
    case 'has tag': return rowTags.some((g) => g.tag === cond.value && (!cond.field || g.field === cond.field || g.field === ''));
  }
}

/**
 * [tool execute]: model_data_1 + condition_1 -> model_data_2.
 * Applies the condition row by row and returns a new version; the input is not mutated.
 */
export function executeCondition(data: ModelData, cond: Condition, tags: ErrorTag[]): { data: ModelData; affected: string[] } {
  const affected: string[] = [];
  const target = cond.target.trim();
  const columns = data.columns.includes(target) ? data.columns : [...data.columns, target];
  const outputColumns = data.outputColumns.includes(target) ? data.outputColumns : [...data.outputColumns, target];
  const rows = data.rows.map((row) => {
    const holds = conditionHolds(cond, row, tags.filter((t) => t.rowId === row.id));
    const next: Row = { ...row };
    if (!(target in next)) next[target] = '';
    if (holds) {
      affected.push(row.id);
      next[target] = cond.action === 'clear' ? '' : cond.newValue;
    }
    return next;
  });
  return {
    data: { ...data, columns, outputColumns, rows, version: data.version + 1, note: describeCondition(cond) },
    affected,
  };
}

export function describeCondition(c: Condition): string {
  const test = c.op === 'is empty' || c.op === 'is not empty' ? `${c.field} ${c.op}` : c.op === 'has tag' ? `row has tag ${c.value}${c.field ? ` on ${c.field}` : ''}` : `${c.field} ${c.op} ${c.value}`;
  const act = c.action === 'clear' ? `clear ${c.target}` : `set ${c.target} = "${c.newValue}"`;
  return `IF ${test} THEN ${act}`;
}

/** Parse CSV text (header row first) into a Table, assigning ids when missing. */
export function parseCsv(text: string): Table {
  const records: string[][] = [];
  let cur: string[] = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { cur.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      cur.push(field); field = '';
      if (cur.some((c) => c !== '')) records.push(cur);
      cur = [];
    } else field += ch;
  }
  cur.push(field);
  if (cur.some((c) => c !== '')) records.push(cur);
  if (!records.length) return { columns: ['id'], rows: [] };
  const header = records[0].map((h) => h.trim());
  const hasId = header.includes('id');
  const columns = hasId ? header : ['id', ...header];
  const rows = records.slice(1).map((r, i) => {
    const row: Row = { id: '' };
    header.forEach((h, j) => (row[h] = r[j] ?? ''));
    if (!hasId || !row.id) row.id = `p${i + 1}`;
    return row;
  });
  return { columns, rows };
}
