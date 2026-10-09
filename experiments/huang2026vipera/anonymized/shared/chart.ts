// tool_2 translate: distribution table (r12/r21/r25/r29) → bar chart SVG (r13/r22/r26/r30).
// Horizontal bars, one panel per dimension, one bar per group (image set or subset).
// Bar length = share of the group's images; the label shows count and share.
import { DistributionTable } from './types';

const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600']; // fixed categorical order
const INK = '#191919';
const INK_2 = '#666666';
const GRID = '#e7e7e7';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function groupColor(index: number): string {
  return SERIES[index % SERIES.length];
}

export function tableToChart(
  table: DistributionTable,
  opts: { title: string; groupLabels?: Record<string, string>; groupTotals: Record<string, number> },
): string {
  const width = 520;
  const labelW = 150;
  const valueW = 90;
  const plotW = width - labelW - valueW - 16;
  const barH = 10;
  const barGap = 2;
  const rowGap = 8;
  const groups = table.groups;
  const rowH = groups.length * barH + (groups.length - 1) * barGap;

  const parts: string[] = [];
  let y = 28;
  parts.push(`<text x="0" y="16" font-size="13" font-weight="600" fill="${INK}">${esc(opts.title)}</text>`);

  if (groups.length > 1) {
    let lx = 0;
    y += 2;
    for (const [gi, g] of groups.entries()) {
      const label = opts.groupLabels?.[g] ?? g;
      parts.push(`<rect x="${lx}" y="${y - 9}" width="10" height="10" rx="2" fill="${groupColor(gi)}"/>`);
      parts.push(`<text x="${lx + 14}" y="${y}" font-size="11" fill="${INK_2}">${esc(truncate(label, 40))}</text>`);
      lx += 14 + Math.min(40, label.length) * 6.2 + 16;
    }
    y += 14;
  }

  const byDim = new Map<string, DistributionTable['rows']>();
  for (const r of table.rows) {
    if (!byDim.has(r.dimension)) byDim.set(r.dimension, []);
    byDim.get(r.dimension)!.push(r);
  }

  for (const [dim, rows] of byDim) {
    y += 6;
    parts.push(`<text x="0" y="${y + 10}" font-size="12" font-weight="600" fill="${INK}">${esc(dim)}</text>`);
    y += 18;
    const top = y;
    for (const r of rows) {
      parts.push(
        `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" font-size="11" text-anchor="end" fill="${INK}">${esc(truncate(r.value, 24))}</text>`,
      );
      for (const [gi, g] of groups.entries()) {
        const total = opts.groupTotals[g] || 1;
        const count = r.counts[g] ?? 0;
        const share = count / total;
        const w = Math.max(count > 0 ? 3 : 0, share * plotW);
        const by = y + gi * (barH + barGap);
        const tip = `${opts.groupLabels?.[g] ?? g} — ${r.value}: ${count} of ${total} (${Math.round(share * 100)}%)`;
        parts.push(
          `<g><title>${esc(tip)}</title>` +
            `<rect x="${labelW}" y="${by - 1}" width="${plotW}" height="${barH + 2}" fill="transparent"/>` +
            (w > 0 ? `<path d="${roundedBar(labelW, by, w, barH)}" fill="${groupColor(gi)}"/>` : '') +
            `<text x="${labelW + w + 4}" y="${by + barH - 1}" font-size="10" fill="${INK_2}">${count} · ${Math.round(share * 100)}%</text></g>`,
        );
      }
      y += rowH + rowGap;
    }
    // baseline
    parts.push(`<line x1="${labelW}" x2="${labelW}" y1="${top - 3}" y2="${y - rowGap + 3}" stroke="${GRID}" stroke-width="1"/>`);
  }

  const height = y + 6;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, sans-serif"><rect width="100%" height="100%" fill="#ffffff"/>${parts.join('')}</svg>`;
}

/** Bar anchored at the baseline with a 4px rounded data end. */
function roundedBar(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
