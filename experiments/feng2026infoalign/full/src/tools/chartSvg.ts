// Renders a chart spec (charts) to SVG markup. Used in the Story view, in layout previews, and on the canvas.
import type { ChartSpec, Palette } from '../../shared/types.ts';

export const esc = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const fmt = (v: number, unit: string) => {
  const n = Math.abs(v) >= 1e9 ? `${+(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e4 ? `${+(v / 1e3).toFixed(1)}k` : `${+v.toFixed(2)}`;
  if (!unit) return n;
  const cur = unit.match(/^([$€£¥])\s*(.*)$/);
  if (cur) return cur[1] + n + (cur[2] ? ' ' + cur[2] : '');
  if (unit === '%') return n + '%';
  return `${n} ${unit}`;
};

/** Returns an inner SVG fragment (no <svg> root) drawn into a w×h box at the origin. */
export function chartSvg(c: ChartSpec, w: number, h: number, pal: Palette, font: string): string {
  const f = `font-family="${esc(font)}, sans-serif"`;
  const t = (x: number, y: number, s: string, size = 11, fill = pal.text, anchor = 'middle', weight = 400) =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}" ${f}>${esc(s)}</text>`;
  const d = c.data;
  const max = Math.max(...d.map((x) => x.value), 0) || 1;
  const min = Math.min(...d.map((x) => x.value), 0);
  const parts: string[] = [];
  const sliceColors = [pal.primary, pal.accent, pal.secondary, pal.muted];
  const sliceColor = (label: string, i: number) => (/^(other|rest|remaining|remainder)/i.test(label) ? pal.muted + '40' : sliceColors[i % sliceColors.length]);

  if (c.type === 'number') {
    const v = d[0];
    parts.push(t(w / 2, h * 0.58, fmt(v.value, c.unit), Math.min(40, h * 0.55), pal.accent, 'middle', 800));
    parts.push(t(w / 2, h * 0.92, v.label || c.title, 11, pal.muted));
    return parts.join('');
  }

  if (c.type === 'pictograph') {
    // 10 figures; filled share = value/100 for percentages, or value/total otherwise
    const total = c.unit === '%' ? 100 : d.reduce((a, x) => a + x.value, 0) || 1;
    const share = Math.max(0, Math.min(1, d[0].value / total));
    const filled = Math.round(share * 10);
    const size = Math.min((w - 20) / 10, h - 30);
    const x0 = (w - size * 10) / 2;
    for (let i = 0; i < 10; i++) {
      const cx = x0 + size * i + size / 2;
      const col = i < filled ? pal.accent : pal.muted + '55';
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${(8 + size * 0.22).toFixed(1)}" r="${(size * 0.18).toFixed(1)}" fill="${col}"/>` +
          `<rect x="${(cx - size * 0.25).toFixed(1)}" y="${(8 + size * 0.44).toFixed(1)}" width="${(size * 0.5).toFixed(1)}" height="${(size * 0.5).toFixed(1)}" rx="${(size * 0.15).toFixed(1)}" fill="${col}"/>`,
      );
    }
    parts.push(t(w / 2, h - 6, `${fmt(d[0].value, c.unit)} ${d[0].label}`.trim(), 11, pal.text));
    return parts.join('');
  }

  if (c.type === 'pie' || c.type === 'donut') {
    const total = d.reduce((a, x) => a + Math.max(0, x.value), 0) || 1;
    const r = Math.min(h / 2 - 6, w * 0.22);
    const cx = r + 8;
    const cy = h / 2;
    let a0 = -Math.PI / 2;
    d.forEach((x, i) => {
      const a1 = a0 + (2 * Math.PI * Math.max(0, x.value)) / total;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
      const col = sliceColor(x.label, i);
      if (a1 - a0 >= 2 * Math.PI - 1e-6) parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/>`);
      else parts.push(`<path d="M ${cx} ${cy} L ${p(a0)} A ${r} ${r} 0 ${large} 1 ${p(a1)} Z" fill="${col}"/>`);
      a0 = a1;
    });
    if (c.type === 'donut') {
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${(r * 0.58).toFixed(1)}" fill="${pal.background}"/>`);
      parts.push(t(cx, cy + 5, fmt(d[0].value, c.unit.length <= 2 ? c.unit : ''), Math.max(10, r * 0.38), pal.text, 'middle', 700));
    }
    d.slice(0, 5).forEach((x, i) => {
      const ly = cy - (Math.min(d.length, 5) * 16) / 2 + i * 16 + 10;
      parts.push(`<rect x="${cx + r + 14}" y="${ly - 9}" width="10" height="10" rx="2" fill="${sliceColor(x.label, i)}"/>`);
      parts.push(t(cx + r + 30, ly, `${x.label} ${fmt(x.value, c.unit)}`, 11, pal.text, 'start'));
    });
    return parts.join('');
  }

  if (c.type === 'line') {
    const top = 16;
    const bottom = h - 20;
    const left = 10;
    const right = w - 10;
    const range = max - min || 1;
    const px = (i: number) => left + (d.length === 1 ? (right - left) / 2 : ((right - left) * i) / (d.length - 1));
    const py = (v: number) => bottom - ((v - min) / range) * (bottom - top);
    parts.push(`<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="${pal.muted}" stroke-width="1"/>`);
    parts.push(
      `<polyline fill="none" stroke="${pal.primary}" stroke-width="2.5" stroke-linejoin="round" points="${d.map((x, i) => `${px(i).toFixed(1)},${py(x.value).toFixed(1)}`).join(' ')}"/>`,
    );
    d.forEach((x, i) => {
      const last = i === d.length - 1;
      parts.push(`<circle cx="${px(i).toFixed(1)}" cy="${py(x.value).toFixed(1)}" r="${last ? 4 : 3}" fill="${last ? pal.accent : pal.primary}"/>`);
      if (i === 0 || last || d.length <= 6) parts.push(t(px(i), py(x.value) - 7, fmt(x.value, c.unit), 10, pal.text));
      parts.push(t(px(i), h - 5, x.label, 10, pal.muted));
    });
    return parts.join('');
  }

  // bar (horizontal bars read well in narrow boxes)
  const n = d.length;
  const labelW = Math.min(w * 0.35, Math.max(...d.map((x) => x.label.length)) * 6.2 + 6);
  const valW = 52;
  const barMax = Math.max(10, w - labelW - valW);
  const bh = Math.min(22, (h - 4) / n - 4);
  const y0 = (h - n * (bh + 4)) / 2;
  const topIdx = d.reduce((bi, x, i) => (x.value > d[bi].value ? i : bi), 0);
  d.forEach((x, i) => {
    const y = y0 + i * (bh + 4);
    const bw = Math.max(1, (Math.max(0, x.value) / max) * barMax);
    parts.push(t(labelW - 4, y + bh * 0.72, x.label, 10, pal.text, 'end'));
    parts.push(`<rect x="${labelW}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${i === topIdx ? pal.accent : pal.primary}"/>`);
    parts.push(t(labelW + bw + 4, y + bh * 0.72, fmt(x.value, c.unit), 10, pal.text, 'start', 600));
  });
  return parts.join('');
}
