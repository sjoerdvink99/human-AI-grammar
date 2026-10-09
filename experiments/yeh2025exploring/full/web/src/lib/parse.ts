// Parse an uploaded CSV (text + optional category column) or TXT (one sentence per line).
export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (q) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

export function parseDataset(filename: string, content: string): { text: string; category: string | null }[] {
  if (!filename.toLowerCase().endsWith('.csv')) {
    return content.split(/\r?\n/).map((t) => t.trim()).filter(Boolean).map((text) => ({ text, category: null }));
  }
  const rows = parseCsv(content);
  const header = rows[0].map((h) => h.trim().toLowerCase());
  let ti = header.findIndex((h) => ['text', 'sentence', 'content', 'utterance'].includes(h));
  const ci = header.findIndex((h) => ['category', 'label', 'class', 'intent', 'topic'].includes(h));
  const hasHeader = ti >= 0 || ci >= 0;
  if (ti < 0) ti = 0;
  return rows.slice(hasHeader ? 1 : 0).map((r) => ({ text: (r[ti] ?? '').trim(), category: ci >= 0 ? (r[ci] ?? '').trim() || null : null })).filter((r) => r.text);
}
