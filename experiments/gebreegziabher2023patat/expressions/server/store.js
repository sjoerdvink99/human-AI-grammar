// Workspace state, persisted to data/workspace.json. Names follow the design identifiers.
const fs = require('fs');
const path = require('path');

const FILE = process.env.WORKSPACE_FILE || path.join(__dirname, '..', 'data', 'workspace.json');
const PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];

function empty() {
  return {
    reviews: { columns: ['id', 'text'], rows: [] },            // reviews_1: artifact tabular
    codebook: { version: 1, codes: [], history: [] },          // codebook_n: artifact record
    annotations: { version: 1, items: [] },                    // annotations_n: label record*
    candidatePatterns: { version: 1, items: [] },              // candidate_patterns_n: artifact formal*
    predictionPatterns: { version: 1, items: [] },             // prediction_patterns_n: artifact formal*
    linearWeights: null,                                       // linear_weights_1: artifact numeric
    codePredictions: [],                                       // code_predictions_1 / revised_code_predictions_1
    matchedSpans: [],                                          // matched_spans_1: selection language*
    curated: null,                                             // process 3 outputs
    lastRun: null,
    seq: 1,
  };
}

let state = load();

function load() {
  try { return { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return empty(); }
}
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 1));
}
function get() { return state; }
function reset(next) { state = { ...empty(), ...(next || {}) }; save(); return state; }
function nextId(prefix) { const id = `${prefix}${state.seq++}`; return id; }
function colorFor(i) { return PALETTE[i % PALETTE.length]; }

/** Minimal RFC-4180 CSV parser. */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/** CSV text -> reviews table. Text column: "text", "review", "content", "body", else the longest column. */
function reviewsFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row');
  const header = rows[0].map((h) => h.trim());
  const lower = header.map((h) => h.toLowerCase());
  let ti = ['text', 'review', 'review_text', 'content', 'body', 'comment'].map((n) => lower.indexOf(n)).find((i) => i >= 0);
  if (ti === undefined) {
    const avg = header.map((_, j) => rows.slice(1).reduce((s, r) => s + (r[j] || '').length, 0));
    ti = avg.indexOf(Math.max(...avg));
  }
  const ii = lower.indexOf('id');
  const extra = header.filter((_, j) => j !== ti && j !== ii);
  const seen = new Set();
  const out = rows.slice(1).filter((r) => (r[ti] || '').trim()).map((r, k) => {
    let id = ii >= 0 && r[ii] ? String(r[ii]).trim() : `r${k + 1}`;
    if (seen.has(id)) id = `${id}_${k + 1}`;
    seen.add(id);
    const row = { id, text: r[ti].trim() };
    header.forEach((h, j) => { if (j !== ti && j !== ii) row[h] = r[j]; });
    return row;
  });
  if (!out.length) throw new Error('No non-empty review texts found');
  return { columns: ['id', 'text', ...extra], rows: out };
}

module.exports = { get, save, reset, nextId, colorFor, reviewsFromCsv, parseCsv };
