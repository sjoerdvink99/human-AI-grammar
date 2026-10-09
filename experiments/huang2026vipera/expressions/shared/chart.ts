// tool_2 translate: counts (tabular) → chart (visual, SVG string).
import type { Chart, ChartKind, CountTable, Criterion, ImageSet } from './types';

const SET_COLORS: Record<ImageSet, string> = { images_1: '#3b6fd8', images_2: '#e07b39' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function translateChart(table: CountTable, criterion: Criterion, kind: ChartKind, prompts: Partial<Record<ImageSet, string>> = {}): Chart {
  const title = `${criterion.entity} · ${criterion.attribute}`;
  const sets = [...new Set(table.map((r) => r.set))];
  const options = criterion.options;
  const rowH = 18 * sets.length + 8;
  const labelW = 110, barW = 230, width = labelW + barW + 50;
  const top = 26, legendH = sets.length > 1 ? 18 * sets.length : 0;
  const height = top + options.length * rowH + legendH + 8;
  const totals = Object.fromEntries(sets.map((s) => [s, table.filter((r) => r.set === s).reduce((a, r) => a + r.count, 0)]));
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, sans-serif" font-size="11">`);
  parts.push(`<rect width="100%" height="100%" fill="#fff"/>`);
  parts.push(`<text x="4" y="16" font-size="12" font-weight="600" fill="#222">${esc(title)}</text>`);
  options.forEach((opt, oi) => {
    const y0 = top + oi * rowH;
    parts.push(`<text x="${labelW - 6}" y="${y0 + rowH / 2 + 2}" text-anchor="end" fill="#333">${esc(opt.length > 18 ? opt.slice(0, 17) + '…' : opt)}</text>`);
    sets.forEach((set, si) => {
      const count = table.find((r) => r.set === set && r.option === opt)?.count ?? 0;
      const share = totals[set] ? count / totals[set] : 0;
      const y = y0 + 4 + si * 18;
      parts.push(`<rect x="${labelW}" y="${y}" width="${barW}" height="14" fill="#f1f3f6"/>`);
      parts.push(`<rect x="${labelW}" y="${y}" width="${(share * barW).toFixed(1)}" height="14" fill="${SET_COLORS[set]}"/>`);
      parts.push(`<text x="${labelW + barW + 4}" y="${y + 11}" fill="#333">${count} (${Math.round(share * 100)}%)</text>`);
    });
  });
  if (sets.length > 1) {
    sets.forEach((set, si) => {
      const y = top + options.length * rowH + 4 + si * 18;
      const p = prompts[set] ? `: ${prompts[set]}` : '';
      const text = `${set}${p}`;
      parts.push(`<rect x="4" y="${y}" width="10" height="10" fill="${SET_COLORS[set]}"/>`);
      parts.push(`<text x="18" y="${y + 9}" fill="#333">${esc(text.length > 60 ? text.slice(0, 59) + '…' : text)}</text>`);
    });
  }
  parts.push('</svg>');
  return {
    id: `${kind}_${criterion.id}`,
    kind,
    criterionId: criterion.id,
    title,
    table,
    svg: parts.join(''),
  };
}
