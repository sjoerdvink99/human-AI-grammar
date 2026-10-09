// tool_4 translate — per-paper table → pivot table (label × year) + stacked bar chart (SVG).

const PALETTE = ['#4E79A7', '#F28E2B', '#59A14F', '#E15759', '#B07AA1', '#76B7B2', '#EDC948', '#9C755F', '#FF9DA7', '#BAB0AC'];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function pivotAndChart(table) {
  const labels = [...new Set(table.rows.map((r) => r.label))];
  labels.sort((a, b) => table.rows.filter((r) => r.label === b).length - table.rows.filter((r) => r.label === a).length);
  const years = [...new Set(table.rows.map((r) => r.year))].sort((a, b) => a - b);
  const counts = labels.map((l) => years.map((y) => table.rows.filter((r) => r.label === l && r.year === y).length));
  const pivot = {
    columns: ['label', ...years.map(String), 'total'],
    rows: labels.map((l, i) => ({ label: l, ...Object.fromEntries(years.map((y, j) => [String(y), counts[i][j]])), total: counts[i].reduce((s, x) => s + x, 0) })),
  };
  return { pivot, svg: stackedBars(labels, years, counts) };
}

function stackedBars(labels, years, counts) {
  const W = 760, legendH = 22 * Math.ceil(labels.length / 2), H = 300 + legendH;
  const m = { l: 40, r: 12, t: 16, b: 34 + legendH };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const totals = years.map((_, j) => counts.reduce((s, row) => s + row[j], 0));
  const max = Math.max(1, ...totals);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const bw = Math.min(48, (iw / Math.max(1, years.length)) * 0.7);
  const x = (j) => m.l + (iw / years.length) * (j + 0.5);
  const y = (v) => m.t + ih - (v / top) * ih;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Papers per year by label" font-family="system-ui, sans-serif" font-size="11">`;
  for (let v = 0; v <= top; v += step) {
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e5e5"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end" fill="#666">${v}</text>`;
  }
  years.forEach((yr, j) => {
    let acc = 0;
    labels.forEach((l, i) => {
      const c = counts[i][j];
      if (!c) return;
      s += `<rect x="${x(j) - bw / 2}" y="${y(acc + c) + 1}" width="${bw}" height="${Math.max(0, y(acc) - y(acc + c) - 1)}" fill="${PALETTE[i % PALETTE.length]}"><title>${esc(l)} — ${yr}: ${c}</title></rect>`;
      acc += c;
    });
    s += `<text x="${x(j)}" y="${m.t + ih + 16}" text-anchor="middle" fill="#444">${yr}</text>`;
  });
  labels.forEach((l, i) => {
    const lx = m.l + (i % 2) * (iw / 2), ly = H - legendH + Math.floor(i / 2) * 22 + 4;
    s += `<rect x="${lx}" y="${ly}" width="12" height="12" rx="2" fill="${PALETTE[i % PALETTE.length]}"/><text x="${lx + 18}" y="${ly + 10}" fill="#222">${esc(l.length > 55 ? l.slice(0, 54) + '…' : l)}</text>`;
  });
  return s + '</svg>';
}

function niceStep(max) {
  const raw = max / 5;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  for (const f of [1, 2, 5, 10]) if (f * p >= raw) return Math.max(1, f * p);
  return Math.max(1, 10 * p);
}

export { PALETTE };
