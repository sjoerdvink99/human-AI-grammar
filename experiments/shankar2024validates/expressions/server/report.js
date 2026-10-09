// Process 8, [tool_3 translate]: alignment_metrics + confusion_matrices → alignment_report (SVG).
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = v => (v == null ? '–' : `${Math.round(v * 100)}%`);

export function tool3_renderReport({ alignment_metrics, confusion_matrices }) {
  const W = 760, rowH = 34, barX = 260, barW = 200;
  const headerH = 90;
  const listH = Math.max(1, confusion_matrices.length) * rowH + 30;
  const H = headerH + listH;
  const m = alignment_metrics;
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" font-family="system-ui, sans-serif" font-size="12" role="img" aria-label="Alignment report">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
  parts.push(`<text x="12" y="22" font-size="15" font-weight="600">Selected assertion set: ${m.assertions} assertion(s), ${m.graded} graded outputs</text>`);
  const stat = (x, label, v, good) => {
    parts.push(`<text x="${x}" y="50" fill="#555">${label}</text>`);
    parts.push(`<text x="${x}" y="74" font-size="20" font-weight="600" fill="${good ? '#1a7f37' : '#b42318'}">${pct(v)}</text>`);
  };
  stat(12, 'Coverage (bad outputs caught)', m.coverage, (m.coverage ?? 0) >= 0.5);
  stat(230, 'False failure rate (good outputs failed)', m.ffr, (m.ffr ?? 0) <= 0.2);
  stat(500, 'Alignment', m.alignment, (m.alignment ?? 0) >= 0.5);

  let y = headerH + 16;
  parts.push(`<text x="12" y="${y}" fill="#555">Assertion</text><text x="${barX}" y="${y}" fill="#555">Coverage ▮  False failure ▮</text><text x="${barX + barW + 40}" y="${y}" fill="#555">Confusion (rows: human bad/good · cols: fails/passes)</text>`);
  y += 8;
  if (!confusion_matrices.length) parts.push(`<text x="12" y="${y + 20}" fill="#888">No assertions selected.</text>`);
  for (const cm of confusion_matrices) {
    const bad = cm.tp + cm.fn, good = cm.fp + cm.tn;
    const cov = bad ? cm.tp / bad : 0, ffr = good ? cm.fp / good : 0;
    const label = `${cm.criterionName}: ${cm.name}`;
    parts.push(`<text x="12" y="${y + 20}">${esc(label.length > 38 ? label.slice(0, 37) + '…' : label)}<title>${esc(label)}</title></text>`);
    parts.push(`<rect x="${barX}" y="${y + 6}" width="${barW}" height="9" fill="#eee"/><rect x="${barX}" y="${y + 6}" width="${barW * cov}" height="9" fill="#2f6fde"/>`);
    parts.push(`<rect x="${barX}" y="${y + 18}" width="${barW}" height="9" fill="#eee"/><rect x="${barX}" y="${y + 18}" width="${barW * ffr}" height="9" fill="#d9480f"/>`);
    parts.push(`<text x="${barX + barW + 6}" y="${y + 15}" font-size="10">${pct(bad ? cov : null)}</text><text x="${barX + barW + 6}" y="${y + 27}" font-size="10">${pct(good ? ffr : null)}</text>`);
    const cx = barX + barW + 40, cells = [[cm.tp, cm.fn, '#d3e3fd'], [cm.fp, cm.tn, '#fde2d3']];
    cells.forEach(([a, b, fill], i) => {
      parts.push(`<rect x="${cx}" y="${y + 4 + i * 13}" width="40" height="12" fill="${fill}"/><text x="${cx + 20}" y="${y + 14 + i * 13}" text-anchor="middle" font-size="10">${a}</text>`);
      parts.push(`<rect x="${cx + 42}" y="${y + 4 + i * 13}" width="40" height="12" fill="#f3f3f3"/><text x="${cx + 62}" y="${y + 14 + i * 13}" text-anchor="middle" font-size="10">${b}</text>`);
    });
    y += rowH;
  }
  parts.push('</svg>');
  return parts.join('');
}
