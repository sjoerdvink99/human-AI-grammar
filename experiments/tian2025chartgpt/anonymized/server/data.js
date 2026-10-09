// r1 (table) storage and tool_2 extract: r1 -> r3 (table metadata).
import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';

const SAMPLES = path.resolve('data/samples');
const UPLOADS = path.resolve('data/uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

/** @typedef {{id:string,name:string,columns:string[],rows:object[]}} Table  (r1) */

const cache = new Map();

export function parseCsv(text) {
  const res = Papa.parse(text.trim(), { header: true, dynamicTyping: true, skipEmptyLines: true });
  const columns = (res.meta.fields || []).filter(Boolean);
  if (!columns.length) throw new Error('CSV has no header row');
  const rows = res.data.filter((r) => r && typeof r === 'object');
  if (!rows.length) throw new Error('CSV has no data rows');
  return { columns, rows };
}

export function listTables() {
  const list = [];
  for (const [dir, kind] of [[SAMPLES, 'sample'], [UPLOADS, 'upload']]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.csv')).sort()) {
      list.push({ id: `${kind}:${f.replace(/\.csv$/, '')}`, name: f, kind });
    }
  }
  return list;
}

/** @returns {Table} r1 */
export function loadTable(id) {
  if (cache.has(id)) return cache.get(id);
  const [kind, name] = String(id).split(':');
  if (!/^[\w.-]+$/.test(name || '')) throw new Error('bad table id');
  const dir = kind === 'sample' ? SAMPLES : kind === 'upload' ? UPLOADS : null;
  if (!dir) throw new Error('bad table id');
  const file = path.join(dir, `${name}.csv`);
  if (!fs.existsSync(file)) throw new Error(`unknown table ${id}`);
  const t = { id, name: `${name}.csv`, ...parseCsv(fs.readFileSync(file, 'utf8')) };
  cache.set(id, t);
  return t;
}

export function saveUpload(filename, text) {
  parseCsv(text); // validate
  const base = String(filename || 'upload').replace(/\.csv$/i, '').replace(/[^\w-]+/g, '_').slice(0, 40) || 'upload';
  fs.writeFileSync(path.join(UPLOADS, `${base}.csv`), text);
  cache.delete(`upload:${base}`);
  return `upload:${base}`;
}

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+Z?)?$/;

/**
 * tool_2 extract: r1 -> r3. Column types, statistics and example values.
 * @param {Table} table
 */
export function extractMetadata(table) {
  const n = table.rows.length;
  const columns = table.columns.map((name) => {
    const vals = table.rows.map((r) => r[name]).filter((v) => v !== null && v !== undefined && v !== '');
    const nums = vals.filter((v) => typeof v === 'number');
    const distinct = [...new Set(vals.map(String))];
    let type = 'nominal';
    if (vals.length && nums.length === vals.length) type = 'quantitative';
    else if (vals.length && vals.every((v) => typeof v === 'string' && DATE_RE.test(v))) type = 'temporal';
    const col = { name, type, distinct: distinct.length, missing: n - vals.length };
    if (type === 'quantitative') {
      col.min = Math.min(...nums);
      col.max = Math.max(...nums);
      col.mean = +(nums.reduce((a, b) => a + b, 0) / nums.length).toPrecision(4);
    } else if (type === 'temporal') {
      const s = [...distinct].sort();
      col.min = s[0];
      col.max = s[s.length - 1];
    } else {
      col.examples = distinct.slice(0, 8);
    }
    return col;
  });
  return { table: table.id, name: table.name, rowCount: n, columns };
}

export function metadataSummary(meta) {
  return meta.columns.map((c) => {
    let s = `- ${c.name} (${c.type}, ${c.distinct} distinct`;
    if (c.type === 'quantitative' || c.type === 'temporal') s += `, range ${c.min} .. ${c.max}`;
    if (c.examples) s += `, e.g. ${c.examples.slice(0, 6).join(' | ')}`;
    return s + ')';
  }).join('\n');
}
