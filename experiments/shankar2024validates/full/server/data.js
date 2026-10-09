// Parsing of uploaded pipeline_pairs (JSON or CSV) into {id, vars, output} records.

export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/**
 * Accepts: JSON array of {vars?: {...}, output, ...otherFields} or CSV with an "output" column.
 * Every column/field other than output/id/vars becomes a template variable.
 */
export function parsePairs(text) {
  const t = String(text || '').trim();
  if (!t) throw new Error('no pipeline data provided');
  let objs;
  if (t.startsWith('[') || t.startsWith('{')) {
    const parsed = JSON.parse(t);
    objs = Array.isArray(parsed) ? parsed : parsed.pairs || parsed.pipeline_pairs;
    if (!Array.isArray(objs)) throw new Error('JSON must be an array of objects');
  } else {
    objs = parseCSV(t);
  }
  const pairs = objs.map((o, i) => {
    if (!o || typeof o !== 'object') throw new Error(`row ${i + 1} is not an object`);
    const output = o.output ?? o.response ?? o.completion;
    if (output == null || String(output).trim() === '') throw new Error(`row ${i + 1} has no "output"`);
    const vars = { ...(o.vars && typeof o.vars === 'object' ? o.vars : {}) };
    for (const [k, v] of Object.entries(o)) {
      if (!['output', 'response', 'completion', 'vars', 'id'].includes(k)) vars[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    return { id: `p${i + 1}`, vars, output: String(output) };
  });
  if (pairs.length < 2) throw new Error('need at least 2 pipeline pairs');
  if (pairs.length > 500) throw new Error('at most 500 pipeline pairs are supported');
  return pairs;
}

/** Fill a prompt template's {var} placeholders for display. */
export function fillTemplate(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
