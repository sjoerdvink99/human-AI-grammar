// Deterministic tool steps of process 1.
import Papa from 'papaparse';

export const MAX_ROWS = Number(process.env.MAX_ROWS || 60);
const MAX_TEXT = 500;

export function parseCsv(csv) {
  const res = Papa.parse(csv.trim(), { header: true, skipEmptyLines: true });
  if (!res.meta.fields?.length) throw new Error('CSV has no header row');
  return { columns: res.meta.fields, rows: res.data };
}

/** tool_1 select: r1 -> r2. Keep rows with some content; deterministic even sample down to MAX_ROWS. */
export function tool1Select(r1, maxRows = MAX_ROWS) {
  const rows = r1.rows.filter(r => Object.values(r).some(v => String(v ?? '').trim()));
  if (rows.length <= maxRows) return { ...r1, rows };
  const step = rows.length / maxRows;
  return { ...r1, rows: Array.from({ length: maxRows }, (_, i) => rows[Math.floor(i * step)]) };
}

/** tool_2 extract: r2 -> r3. Text column = longest average string; metadata = up to 3 short columns. */
export function tool2Extract(r2) {
  const avgLen = c => r2.rows.reduce((s, r) => s + String(r[c] ?? '').length, 0) / Math.max(1, r2.rows.length);
  const idCol = r2.columns.find(c => /^(id|_id|key)$/i.test(c));
  const candidates = r2.columns.filter(c => c !== idCol);
  const textColumn = [...candidates].sort((a, b) => avgLen(b) - avgLen(a))[0];
  const metaColumns = candidates.filter(c => c !== textColumn).slice(0, 3);
  // group column: the first metadata column (in table order) with 2..12 distinct values
  const distinct = c => new Set(r2.rows.map(r => r[c])).size;
  const groupColumn = metaColumns.find(c => distinct(c) >= 2 && distinct(c) <= 12) || null;
  const rows = r2.rows.map((r, i) => {
    const out = { id: idCol ? String(r[idCol]) : String(i + 1), text: r[textColumn] };
    for (const c of metaColumns) out[c] = r[c];
    return out;
  });
  return { textColumn, metaColumns, groupColumn, rows };
}

/** tool_3 modify: r3 -> r4. Normalise whitespace, truncate, drop empty and duplicate texts. */
export function tool3Modify(r3) {
  const seen = new Set();
  const rows = [];
  for (const r of r3.rows) {
    let text = String(r.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT - 1) + '…';
    const k = text.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    const clean = { ...r, text };
    for (const c of r3.metaColumns) clean[c] = String(r[c] ?? '').trim();
    rows.push(clean);
  }
  return { ...r3, rows };
}

/** tool_4 translate: vectors (r5 or r6) -> 2-D positions (r7 or r8) via PCA, scaled to [-1, 1]. */
export function pca2(vectors) {
  const n = vectors.length, d = vectors[0]?.length || 0;
  if (n === 0) return [];
  const mean = Array(d).fill(0);
  vectors.forEach(v => v.forEach((x, j) => (mean[j] += x / n)));
  const X = vectors.map(v => v.map((x, j) => x - mean[j]));
  const C = Array.from({ length: d }, () => Array(d).fill(0));
  X.forEach(v => { for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) C[i][j] += v[i] * v[j] / n; });
  const comps = [];
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, (_, i) => 1 + ((i * 7 + c * 3) % 5) / 10);
    for (let it = 0; it < 200; it++) {
      let nw = C.map(row => row.reduce((s, x, j) => s + x * w[j], 0));
      for (const p of comps) { const dot = nw.reduce((s, x, j) => s + x * p[j], 0); nw = nw.map((x, j) => x - dot * p[j]); }
      const norm = Math.hypot(...nw) || 1;
      w = nw.map(x => x / norm);
    }
    // sign convention: largest-magnitude loading positive, for stable layouts
    const big = w.reduce((bi, x, i) => (Math.abs(x) > Math.abs(w[bi]) ? i : bi), 0);
    if (w[big] < 0) w = w.map(x => -x);
    comps.push(w);
  }
  const pts = X.map(v => comps.map(p => v.reduce((s, x, j) => s + x * p[j], 0)));
  const scale = Math.max(1e-9, ...pts.flat().map(Math.abs));
  return pts.map(([x, y]) => ({ x: x / scale, y: y / scale }));
}
export const tool4Translate = pca2;
