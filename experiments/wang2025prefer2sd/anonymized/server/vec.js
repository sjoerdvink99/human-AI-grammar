// Deterministic numeric helpers used by tool_2 (projection), tool_3 (match/execute) and tool_4 (metrics).

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') inQ = false;
      else cell += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, j) => [h, (r[j] ?? '').trim()])));
}

export const dist = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0));

/** Column-wise z-score of a matrix (rows = items). */
export function zscore(M) {
  if (!M.length) return M;
  const d = M[0].length;
  const mean = Array(d).fill(0), sd = Array(d).fill(0);
  for (const r of M) r.forEach((x, j) => (mean[j] += x / M.length));
  for (const r of M) r.forEach((x, j) => (sd[j] += (x - mean[j]) ** 2 / M.length));
  return M.map((r) => r.map((x, j) => (sd[j] > 1e-12 ? (x - mean[j]) / Math.sqrt(sd[j]) : 0)));
}

/** First two principal components via power iteration with deflation. */
export function pca2(M) {
  const n = M.length;
  if (!n) return [];
  const d = M[0].length;
  const mean = Array(d).fill(0);
  for (const r of M) r.forEach((x, j) => (mean[j] += x / n));
  const X = M.map((r) => r.map((x, j) => x - mean[j]));
  const C = Array.from({ length: d }, () => Array(d).fill(0));
  for (const r of X) for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) C[i][j] += (r[i] * r[j]) / n;
  const comps = [];
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: d }, (_, i) => 1 / Math.sqrt(d) + (i === k ? 0.1 : 0));
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = C.map((row) => row.reduce((s, c, j) => s + c * v[j], 0));
      const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      v = w.map((x) => x / norm);
      lambda = norm;
    }
    comps.push(v);
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) C[i][j] -= lambda * v[i] * v[j];
  }
  return X.map((r) => comps.map((v) => r.reduce((s, x, j) => s + x * v[j], 0)));
}

/** Gower-style distance over metadata fields (numbers range-normalised, strings equal/unequal). */
export function metaDistanceFn(rows, cols) {
  const ranges = {};
  for (const c of cols) {
    const nums = rows.map((r) => r[c]).filter((x) => typeof x === 'number');
    if (nums.length === rows.length) ranges[c] = Math.max(...nums) - Math.min(...nums) || 1;
  }
  return (a, b) => {
    if (!cols.length) return 0;
    let s = 0;
    for (const c of cols) s += ranges[c] != null ? Math.abs(a[c] - b[c]) / ranges[c] : a[c] === b[c] ? 0 : 1;
    return s / cols.length;
  };
}
