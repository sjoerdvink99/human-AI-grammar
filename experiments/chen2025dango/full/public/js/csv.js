// CSV → Table {name, columns, rows}. Numeric columns become numbers; empty cells become null.
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', i = 0, quoted = false;
  text = text.replace(/^﻿/, '');
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"') { quoted = true; i++; continue; }
    if (ch === ',') { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export function coerce(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (s === '') return null;
  if (/^-?\d+(\.\d+)?$/.test(s) && !/^-?0\d/.test(s)) return Number(s);
  return s;
}

export function tableFromCsv(name, text) {
  const [header, ...body] = parseCsv(text);
  if (!header) throw new Error(`${name}: empty file`);
  const columns = header.map((h, i) => h.trim() || `column_${i + 1}`);
  const rows = body.map((r) => columns.map((_, i) => coerce(r[i])));
  return { name: safeName(name), columns, rows };
}

export function safeName(name) {
  let n = String(name).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();
  if (!n) n = 'table';
  if (/^\d/.test(n)) n = `t_${n}`;
  return n;
}
