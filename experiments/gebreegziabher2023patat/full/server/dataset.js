// Parse an uploaded dataset into a list of text items (reviews_1).
// CSV: uses a column named text/review/content/comment/response, else the column with the longest values.
// TXT: one item per non-empty line.

export function parseCSV(src) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function parseDataset(src, name = '') {
  if (!/\.csv$/i.test(name)) return src.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const rows = parseCSV(src);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  let col = header.findIndex((h) => ['text', 'review', 'content', 'comment', 'response', 'body'].includes(h));
  if (col < 0) {
    const avg = header.map((_, j) => rows.slice(1).reduce((s, r) => s + (r[j]?.length || 0), 0));
    col = avg.indexOf(Math.max(...avg));
  }
  return rows.slice(1).map((r) => (r[col] || '').trim()).filter(Boolean);
}
