// [tool_5 execute]:   spec (r20/r30/r20_2) + working data r11 -> chart data (r21/r31/r36)
// [tool_5 translate]: chart data + spec -> SVG chart (r22/r32/r37)

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function fmt(v) {
  if (v == null || Number.isNaN(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  if (a >= 100) return String(Math.round(v));
  if (a >= 1) return String(Math.round(v * 10) / 10);
  return String(Math.round(v * 100) / 100);
}

const AGG = {
  sum: (a) => a.reduce((s, v) => s + v, 0),
  mean: (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0),
  count: (a) => a.length,
  min: (a) => Math.min(...a),
  max: (a) => Math.max(...a),
};

/** tool_5 execute */
export function executeSpec(spec, r11) {
  const types = Object.fromEntries(r11.columns.map((c) => [c.name, c.type]));
  let rows = r11.rows;
  if (spec.filter) rows = rows.filter((r) => spec.filter.values.includes(String(r[spec.filter.field])));
  const yName = spec.agg === 'count' ? 'count' : `${spec.agg}_${spec.y}`;
  if (spec.mark === 'scatter') {
    const cols = [spec.x, spec.y, ...(spec.color ? [spec.color] : [])];
    return { columns: cols, rows: rows.slice(0, 800).map((r) => Object.fromEntries(cols.map((c) => [c, r[c]]))), x: spec.x, y: spec.y, color: spec.color };
  }
  const groups = new Map();
  for (const r of rows) {
    const key = JSON.stringify([r[spec.x], spec.color ? r[spec.color] : null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(spec.agg === 'count' ? 1 : Number(r[spec.y]));
  }
  let out = [...groups.entries()].map(([k, vals]) => {
    const [x, c] = JSON.parse(k);
    const row = { [spec.x]: x };
    if (spec.color) row[spec.color] = c;
    row[yName] = Math.round(AGG[spec.agg](vals.filter((v) => !Number.isNaN(v))) * 100) / 100;
    return row;
  });
  const totals = new Map();
  for (const r of out) totals.set(r[spec.x], (totals.get(r[spec.x]) || 0) + r[yName]);
  if (types[spec.x] === 'temporal' || types[spec.x] === 'numeric') {
    out.sort((a, b) => (a[spec.x] < b[spec.x] ? -1 : a[spec.x] > b[spec.x] ? 1 : 0));
  } else if (spec.sort === 'asc' || spec.sort === 'desc' || spec.limit) {
    const dir = spec.sort === 'asc' ? 1 : -1;
    out.sort((a, b) => dir * (totals.get(a[spec.x]) - totals.get(b[spec.x])));
  }
  if (spec.limit && types[spec.x] === 'categorical') {
    const keep = new Set([...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, spec.limit).map((e) => e[0]));
    out = out.filter((r) => keep.has(r[spec.x]));
  }
  return { columns: [spec.x, ...(spec.color ? [spec.color] : []), yName], rows: out, x: spec.x, y: yName, color: spec.color };
}

function niceTicks(min, max, n = 5) {
  if (min === max) { max = min + 1; }
  const step0 = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const ticks = [];
  for (let v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

const W = 640;
const H = 340;
const M = { t: 30, r: 20, b: 64, l: 56 };

function legend(keys, colorOf, x0 = M.l) {
  let x = x0;
  return keys.map((k) => {
    const s = `<g transform="translate(${x},14)"><rect width="10" height="10" y="-9" fill="${colorOf(k)}"/><text x="14" font-size="11" fill="#444">${esc(k)}</text></g>`;
    x += 24 + String(k).length * 6.5;
    return s;
  }).join('');
}

/** tool_5 translate */
export function renderChart(spec, data, template = {}) {
  const palette = template.palette || ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#9c755f'];
  const font = template.font || 'system-ui, sans-serif';
  const hl = new Set((spec.highlight || []).map(String));
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" class="chart" role="img" font-family='${font}'><title>${esc(spec.title || `${spec.mark} chart`)}</title>`;
  if (!data.rows.length) return `${head}<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#888">No data for this selection</text></svg>`;
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const { x, y, color } = data;
  const seriesKeys = color ? [...new Set(data.rows.map((r) => r[color]))] : [];
  const colorOf = (k) => palette[seriesKeys.indexOf(k) % palette.length];
  let body = '';

  if (spec.mark === 'pie') {
    const total = data.rows.reduce((s, r) => s + Math.max(0, r[y]), 0) || 1;
    let a0 = -Math.PI / 2;
    const cx = W / 2 - 80;
    const cy = H / 2 - 10;
    const R = 120;
    const r0 = 62;
    data.rows.forEach((r, i) => {
      const a1 = a0 + (Math.max(0, r[y]) / total) * 2 * Math.PI;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, rad) => `${cx + Math.cos(a) * rad},${cy + Math.sin(a) * rad}`;
      const fill = hl.size && !hl.has(String(r[x])) ? '#d0d0d0' : palette[i % palette.length];
      body += `<path d="M${p(a0, R)} A${R},${R} 0 ${large} 1 ${p(a1, R)} L${p(a1, r0)} A${r0},${r0} 0 ${large} 0 ${p(a0, r0)} Z" fill="${fill}" stroke="#fff" stroke-width="2"><title>${esc(r[x])}: ${fmt(r[y])} (${Math.round((r[y] / total) * 100)}%)</title></path>`;
      body += `<g transform="translate(${cx + R + 50},${40 + i * 22})"><rect width="12" height="12" fill="${fill}"/><text x="18" y="10" font-size="12" fill="#333">${esc(r[x])} — ${Math.round((r[y] / total) * 100)}%</text></g>`;
      a0 = a1;
    });
    return `${head}${body}</svg>`;
  }

  if (spec.mark === 'scatter') {
    const xs = data.rows.map((r) => Number(r[x]));
    const ys = data.rows.map((r) => Number(r[y]));
    const xt = niceTicks(Math.min(...xs), Math.max(...xs));
    const yt = niceTicks(Math.min(0, Math.min(...ys)), Math.max(...ys));
    const sx = (v) => M.l + ((v - xt[0]) / (xt[xt.length - 1] - xt[0])) * iw;
    const sy = (v) => M.t + ih - ((v - yt[0]) / (yt[yt.length - 1] - yt[0])) * ih;
    body += yt.map((t) => `<line x1="${M.l}" x2="${W - M.r}" y1="${sy(t)}" y2="${sy(t)}" stroke="#eee"/><text x="${M.l - 6}" y="${sy(t) + 4}" font-size="11" text-anchor="end" fill="#666">${fmt(t)}</text>`).join('');
    body += xt.map((t) => `<text x="${sx(t)}" y="${M.t + ih + 16}" font-size="11" text-anchor="middle" fill="#666">${fmt(t)}</text>`).join('');
    body += data.rows.map((r) => `<circle cx="${sx(Number(r[x]))}" cy="${sy(Number(r[y]))}" r="4" fill="${color ? colorOf(r[color]) : palette[0]}" fill-opacity="0.7"><title>${esc(r[x])}, ${esc(r[y])}${color ? ` (${esc(r[color])})` : ''}</title></circle>`).join('');
    body += `<text x="${M.l + iw / 2}" y="${H - 30}" font-size="12" text-anchor="middle" fill="#333">${esc(x)}</text><text transform="translate(14,${M.t + ih / 2}) rotate(-90)" font-size="12" text-anchor="middle" fill="#333">${esc(y)}</text>`;
    if (color) body += legend(seriesKeys, colorOf);
    return `${head}${body}</svg>`;
  }

  const cats = [...new Set(data.rows.map((r) => r[x]))];
  const stackTotals = cats.map((c) => data.rows.filter((r) => r[x] === c).reduce((s, r) => s + r[y], 0));
  const stacked = spec.mark === 'bar' && color;
  const vals = stacked ? stackTotals : data.rows.map((r) => r[y]);
  const yt = niceTicks(Math.min(0, ...vals), Math.max(...vals));
  const sy = (v) => M.t + ih - ((v - yt[0]) / (yt[yt.length - 1] - yt[0])) * ih;
  body += yt.map((t) => `<line x1="${M.l}" x2="${W - M.r}" y1="${sy(t)}" y2="${sy(t)}" stroke="#eee"/><text x="${M.l - 6}" y="${sy(t) + 4}" font-size="11" text-anchor="end" fill="#666">${fmt(t)}</text>`).join('');
  const band = iw / cats.length;
  const rotate = cats.length > 8 || cats.some((c) => String(c).length > 10);
  const every = Math.ceil(cats.length / 24);
  body += cats.map((c, i) => (i % every ? '' : `<text transform="translate(${M.l + band * (i + 0.5)},${M.t + ih + 14})${rotate ? ' rotate(-40)' : ''}" font-size="11" text-anchor="${rotate ? 'end' : 'middle'}" fill="#555">${esc(c)}</text>`)).join('');
  if (spec.mark === 'bar') {
    const bw = Math.max(2, band * 0.72);
    cats.forEach((c, i) => {
      let base = 0;
      const rows = data.rows.filter((r) => r[x] === c);
      for (const r of rows) {
        const fill = color ? colorOf(r[color]) : hl.size ? (hl.has(String(c)) ? template.accent || palette[1] : '#c8c8c8') : palette[0];
        const y0 = sy(base + r[y]);
        const y1 = sy(base);
        body += `<rect x="${M.l + band * i + (band - bw) / 2}" y="${Math.min(y0, y1)}" width="${bw}" height="${Math.abs(y1 - y0)}" fill="${fill}"><title>${esc(c)}${color ? ` · ${esc(r[color])}` : ''}: ${fmt(r[y])}</title></rect>`;
        base += r[y];
      }
      if (!color && cats.length <= 12) body += `<text x="${M.l + band * (i + 0.5)}" y="${sy(base) - 4}" font-size="10" text-anchor="middle" fill="#444">${fmt(base)}</text>`;
    });
  } else {
    const keys = color ? seriesKeys : [null];
    keys.forEach((k, si) => {
      const pts = cats.map((c, i) => { const r = data.rows.find((d) => d[x] === c && (!color || d[color] === k)); return r ? [M.l + band * (i + 0.5), sy(r[y]), r] : null; }).filter(Boolean);
      const dim = hl.size && color && !hl.has(String(k));
      const stroke = color ? colorOf(k) : palette[0];
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
      if (spec.mark === 'area' && pts.length) body += `<path d="${d} L${pts[pts.length - 1][0]},${sy(Math.max(0, yt[0]))} L${pts[0][0]},${sy(Math.max(0, yt[0]))} Z" fill="${stroke}" fill-opacity="${color ? 0.25 : 0.35}"/>`;
      body += `<path d="${d}" fill="none" stroke="${dim ? '#c8c8c8' : stroke}" stroke-width="${dim ? 1.5 : 2.5}"/>`;
      body += pts.map((p) => { const big = hl.has(String(p[2][x])); return `<circle cx="${p[0]}" cy="${p[1]}" r="${big ? 5 : 2.5}" fill="${big ? template.accent || palette[1] : stroke}"><title>${esc(p[2][x])}${color ? ` · ${esc(k)}` : ''}: ${fmt(p[2][y])}</title></circle>`; }).join('');
      if (!color && si === 0 && pts.length) { const last = pts[pts.length - 1]; body += `<text x="${last[0] - 4}" y="${last[1] - 8}" font-size="10" text-anchor="end" fill="#444">${fmt(last[2][y])}</text>`; }
    });
  }
  body += `<text transform="translate(14,${M.t + ih / 2}) rotate(-90)" font-size="12" text-anchor="middle" fill="#333">${esc(y.replace(/_/g, ' '))}</text>`;
  if (color) body += legend(seriesKeys.slice(0, 10), colorOf);
  return `${head}${body}</svg>`;
}
