// Process 1 — (r1 selection categorical) -> [tool_1 execute] -> r2 + r3 + r4 + r5*
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATASET_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'datasets');

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return { header, body };
}

const TEMPORAL = /^\d{4}(-\d{2}(-\d{2})?)?$/;

export function inferType(values) {
  const nonEmpty = values.filter((v) => v !== '' && v != null);
  if (nonEmpty.length && nonEmpty.every((v) => TEMPORAL.test(String(v)) && String(v).length >= 7)) return 'temporal';
  if (nonEmpty.length && nonEmpty.every((v) => v !== '' && !Number.isNaN(Number(v)))) return 'numeric';
  return 'categorical';
}

/** r2: { columns: [{name,type}], rows: [{...}] } */
export function toTable(header, body) {
  const types = header.map((_, j) => inferType(body.map((r) => r[j])));
  const columns = header.map((name, j) => ({ name, type: types[j] }));
  const rows = body.map((r) => Object.fromEntries(header.map((h, j) => [h, types[j] === 'numeric' ? (r[j] === '' ? null : Number(r[j])) : r[j]])));
  return { columns, rows };
}

/** r3: column profile table — one row per column of r2. */
export function profileColumns(table, meta = {}) {
  const rows = table.columns.map(({ name, type }) => {
    const vals = table.rows.map((r) => r[name]);
    const present = vals.filter((v) => v !== null && v !== '' && v !== undefined);
    const distinct = new Set(present);
    const p = { column: name, type, description: meta.columns?.[name] || '', count: present.length, missing: vals.length - present.length, distinct: distinct.size };
    if (type === 'numeric') {
      const nums = present.map(Number);
      p.min = Math.min(...nums);
      p.max = Math.max(...nums);
      p.mean = Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
      const bins = 10;
      const w = (p.max - p.min) / bins || 1;
      p.histogram = Array(bins).fill(0);
      for (const v of nums) p.histogram[Math.min(bins - 1, Math.floor((v - p.min) / w))]++;
    } else {
      const counts = {};
      for (const v of present) counts[v] = (counts[v] || 0) + 1;
      p.top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value, n]) => ({ value, n }));
      if (type === 'temporal') { const s = [...distinct].sort(); p.min = s[0]; p.max = s[s.length - 1]; }
    }
    return p;
  });
  return { columns: ['column', 'type', 'description', 'count', 'missing', 'distinct', 'min', 'max', 'mean'], rows };
}

export function listDatasets() {
  return readdirSync(DATASET_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(DATASET_DIR, d.name, 'data.csv')))
    .map((d) => {
      const meta = JSON.parse(readFileSync(join(DATASET_DIR, d.name, 'meta.json'), 'utf8'));
      return { id: d.name, title: meta.title };
    });
}

/** tool_1 execute: load the selected dataset r1 into r2, r3, r4, r5*. */
export function tool1Execute(r1) {
  const ids = listDatasets().map((d) => d.id);
  if (!ids.includes(r1)) throw new Error(`unknown dataset "${r1}"`); // r1 is categorical: fixed set
  const dir = join(DATASET_DIR, r1);
  const { header, body } = parseCsv(readFileSync(join(dir, 'data.csv'), 'utf8'));
  const r2 = toTable(header, body);
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const r4 = { ...meta, rowCount: r2.rows.length, columnCount: r2.columns.length };
  const r3 = profileColumns(r2, meta);
  const imgDir = join(dir, 'images');
  const r5 = existsSync(imgDir)
    ? readdirSync(imgDir).filter((f) => f.endsWith('.svg')).sort().map((f) => ({ id: f.replace(/\.svg$/, ''), svg: readFileSync(join(imgDir, f), 'utf8') }))
    : [];
  return { r2, r3, r4, r5 };
}
