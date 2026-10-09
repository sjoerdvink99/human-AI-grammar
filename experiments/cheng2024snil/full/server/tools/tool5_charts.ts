// tool_5 translate — chart rendering. (chart_table) -> (chart) as SVG markup.
import type { ChartTable } from '../../shared/types.ts';

const W = 420, H = 230, M = { t: 30, r: 16, b: 40, l: 44 };
const PALETTE = ['#2563eb', '#ea580c', '#059669', '#9333ea', '#dc2626', '#0891b2'];
const INK = '#1f2937', MUTED = '#6b7280', GRID = '#e5e7eb';
const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const short = (s: string, n = 14) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / p) * p;
}

function frame(inner: string, title: string, legend = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(title)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif">
<text x="${M.l}" y="18" font-size="13" font-weight="600" fill="${INK}">${esc(title)}</text>${legend}${inner}</svg>`;
}

function yAxis(min: number, max: number) {
  const ticks = 4;
  let out = '';
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    const y = M.t + (H - M.t - M.b) * (1 - i / ticks);
    out += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="${GRID}"/><text x="${M.l - 6}" y="${y + 4}" font-size="10" text-anchor="end" fill="${MUTED}">${Math.round(v)}</text>`;
  }
  return out;
}

function legendFor(names: string[]) {
  let x = W - M.r;
  let out = '';
  for (let i = names.length - 1; i >= 0; i--) {
    const n = short(names[i], 18);
    x -= n.length * 6 + 20;
    out += `<rect x="${x}" y="8" width="10" height="10" rx="2" fill="${PALETTE[i % PALETTE.length]}"/><text x="${x + 14}" y="17" font-size="10" fill="${MUTED}">${esc(n)}</text>`;
  }
  return out;
}

export function renderChart(t: ChartTable): string {
  const rows = t.rows;
  if (!rows.length) return frame(`<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="${MUTED}" font-size="12">No data for this selection</text>`, t.title);
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  switch (t.chartType) {
    case 'number': {
      const items = rows.slice(0, 3);
      const cw = pw / items.length;
      const inner = items
        .map((r, i) => `<text x="${M.l + cw * i + cw / 2}" y="${M.t + ph / 2 + 10}" text-anchor="middle" font-size="54" font-weight="700" fill="${PALETTE[i]}">${esc(String(r[1]))}</text><text x="${M.l + cw * i + cw / 2}" y="${M.t + ph / 2 + 40}" text-anchor="middle" font-size="12" fill="${MUTED}">${esc(short(String(r[0]), 22))} · ${esc(t.columns[1] ?? '')}</text>`)
        .join('');
      return frame(inner, t.title);
    }
    case 'pie': {
      const total = rows.reduce((a, r) => a + Math.max(0, Number(r[1])), 0) || 1;
      const cx = M.l + 90, cy = M.t + ph / 2 + 4, R = 78, r0 = 42;
      let a0 = -Math.PI / 2, inner = '';
      rows.forEach((r, i) => {
        const v = Math.max(0, Number(r[1]));
        const a1 = a0 + (v / total) * Math.PI * 2;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const p = (a: number, rr: number) => `${cx + rr * Math.cos(a)} ${cy + rr * Math.sin(a)}`;
        if (v > 0) inner += v === total
          ? `<circle cx="${cx}" cy="${cy}" r="${(R + r0) / 2}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="${R - r0}"/>`
          : `<path d="M ${p(a0, R)} A ${R} ${R} 0 ${large} 1 ${p(a1, R)} L ${p(a1, r0)} A ${r0} ${r0} 0 ${large} 0 ${p(a0, r0)} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#fff" stroke-width="2"/>`;
        inner += `<rect x="${cx + 110}" y="${M.t + 20 + i * 22}" width="12" height="12" rx="2" fill="${PALETTE[i % PALETTE.length]}"/><text x="${cx + 128}" y="${M.t + 30 + i * 22}" font-size="12" fill="${INK}">${esc(short(String(r[0]), 22))}: ${v} (${Math.round((v / total) * 100)}%)</text>`;
        a0 = a1;
      });
      return frame(inner, t.title);
    }
    case 'line': {
      const series = t.columns.slice(1);
      const vals = rows.flatMap((r) => r.slice(1).map(Number));
      const min = Math.min(0, ...vals), max = niceMax(Math.max(1, ...vals));
      const lo = min < 0 ? -niceMax(-min) : 0;
      const x = (i: number) => M.l + (rows.length === 1 ? pw / 2 : (pw * i) / (rows.length - 1));
      const y = (v: number) => M.t + ph * (1 - (v - lo) / (max - lo));
      let inner = yAxis(lo, max);
      if (lo < 0) inner += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(0)}" y2="${y(0)}" stroke="${MUTED}" stroke-dasharray="3 3"/>`;
      series.forEach((_, si) => {
        const pts = rows.map((r, i) => `${x(i)},${y(Number(r[si + 1]))}`).join(' ');
        inner += `<polyline points="${pts}" fill="none" stroke="${PALETTE[si % PALETTE.length]}" stroke-width="2.2" stroke-linejoin="round"/>`;
        const last = rows[rows.length - 1];
        inner += `<circle cx="${x(rows.length - 1)}" cy="${y(Number(last[si + 1]))}" r="3.5" fill="${PALETTE[si % PALETTE.length]}"/>`;
      });
      const step = Math.max(1, Math.ceil(rows.length / 5));
      rows.forEach((r, i) => {
        if (i % step === 0 || i === rows.length - 1) inner += `<text x="${x(i)}" y="${H - M.b + 16}" font-size="10" text-anchor="middle" fill="${MUTED}">${esc(String(r[0]))}</text>`;
      });
      return frame(inner, t.title, legendFor(series));
    }
    case 'stacked_bar': {
      const keys = t.columns.slice(1);
      const totals = rows.map((r) => r.slice(1).reduce<number>((a, v) => a + Math.max(0, Number(v)), 0));
      const max = niceMax(Math.max(1, ...totals));
      const bw = Math.min(60, (pw / rows.length) * 0.6);
      let inner = yAxis(0, max);
      rows.forEach((r, i) => {
        const cx = M.l + (pw * (i + 0.5)) / rows.length;
        let acc = 0;
        keys.forEach((_, k) => {
          const v = Math.max(0, Number(r[k + 1]));
          const y0 = M.t + ph * (1 - acc / max), y1 = M.t + ph * (1 - (acc + v) / max);
          if (v) inner += `<rect x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${y0 - y1}" fill="${PALETTE[k % PALETTE.length]}"/>`;
          acc += v;
        });
        inner += `<text x="${cx}" y="${H - M.b + 16}" font-size="10" text-anchor="middle" fill="${MUTED}">${esc(short(String(r[0])))}</text><text x="${cx}" y="${M.t + ph * (1 - acc / max) - 4}" font-size="10" text-anchor="middle" fill="${INK}">${acc}</text>`;
      });
      return frame(inner, t.title, legendFor(keys));
    }
    case 'bar':
    default: {
      const vals = rows.map((r) => Number(r[1]));
      const max = niceMax(Math.max(1, ...vals));
      const lo = Math.min(0, ...vals);
      const bw = Math.min(56, (pw / rows.length) * 0.62);
      let inner = yAxis(lo, max);
      const y = (v: number) => M.t + ph * (1 - (v - lo) / (max - lo));
      rows.forEach((r, i) => {
        const cx = M.l + (pw * (i + 0.5)) / rows.length;
        const v = Number(r[1]);
        inner += `<rect x="${cx - bw / 2}" y="${Math.min(y(v), y(0))}" width="${bw}" height="${Math.abs(y(0) - y(v))}" rx="3" fill="${PALETTE[i === 0 ? 0 : 1]}" opacity="${i === 0 ? 1 : 0.75}"/>`;
        inner += `<text x="${cx}" y="${Math.min(y(v), y(0)) - 4}" font-size="11" text-anchor="middle" fill="${INK}">${v}</text>`;
        inner += `<text x="${cx}" y="${H - M.b + 16}" font-size="10" text-anchor="middle" fill="${MUTED}">${esc(short(String(r[0])))}</text>`;
      });
      return frame(inner, t.title);
    }
  }
}
