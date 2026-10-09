// Process 6 — [model_1 select]: script + uploaded_table + time_range -> chart_data.
// The model only chooses rows and columns; the selection is applied (and validated) in code.
import { callLLMJson } from './llm.ts';
import type { FinancialAttribute, Script, Table, TimeRange } from '../shared/types.ts';

export async function filterTable(
  script: Script,
  table: Table,
  range: TimeRange,
): Promise<Partial<Record<FinancialAttribute, Table>>> {
  const attrs = [...new Set(script.clips.map((c) => c.attribute))].filter((a) => a !== 'non-financial');
  const preview = table.rows
    .slice(0, 150)
    .map((r, i) => `${i}\t${table.columns.map((c) => r[c] ?? '').join('\t')}`)
    .join('\n');
  const prompt = `A journalist uploaded a financial table. For each narrative attribute, choose the rows and columns that hold the evidence
for that attribute within the time range ${range.start}–${range.end}. Always keep one time/period column first if it exists.
If the table holds nothing relevant for an attribute, return empty arrays for it.

Narrative attributes and their captions:
${script.clips.filter((c) => c.attribute !== 'non-financial').map((c) => `- ${c.attribute}: ${c.caption}`).join('\n')}

TABLE (row index, then columns: ${table.columns.join(' | ')}):
${preview}

Return JSON: {"<attribute>": {"columns": ["<exact column name>", ...], "rows": [<row index>, ...]}, ...}`;
  return callLLMJson(
    prompt,
    (v: any) => {
      if (!v || typeof v !== 'object') throw new Error('expected object');
      const out: Partial<Record<FinancialAttribute, Table>> = {};
      for (const a of attrs) {
        const sel = v[a];
        if (!sel) continue;
        const cols: string[] = Array.isArray(sel.columns) ? sel.columns : [];
        const rows: number[] = Array.isArray(sel.rows) ? sel.rows : [];
        for (const c of cols) if (!table.columns.includes(c)) throw new Error(`unknown column "${c}" for ${a}`);
        for (const r of rows) if (!Number.isInteger(r) || r < 0 || r >= table.rows.length) throw new Error(`bad row index ${r}`);
        if (cols.length < 2 || rows.length === 0) continue;
        out[a] = { columns: cols, rows: rows.map((r) => Object.fromEntries(cols.map((c) => [c, table.rows[r][c] ?? null]))) };
      }
      return out;
    },
    { system: 'You are a careful financial data analyst.' },
  );
}

/** Minimal CSV parser (quoted fields supported) used for uploaded_table. Numbers are coerced. */
export function parseCsv(text: string): Table {
  const lines: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cur += '"'), i++;
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') row.push(cur), (cur = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      if (row.some((x) => x.trim())) lines.push(row);
      row = [];
      cur = '';
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) lines.push(row);
  const [header, ...body] = lines;
  if (!header) throw new Error('Empty table');
  const columns = header.map((h, i) => h.trim() || `col${i + 1}`);
  return {
    columns,
    rows: body.map((r) =>
      Object.fromEntries(
        columns.map((c, i) => {
          const raw = (r[i] ?? '').trim();
          const num = Number(raw.replace(/[$,%]/g, ''));
          return [c, raw === '' ? null : Number.isFinite(num) && /\d/.test(raw) ? num : raw];
        }),
      ),
    ),
  };
}
