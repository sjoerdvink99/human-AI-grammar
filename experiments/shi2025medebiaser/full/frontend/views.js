// Visual tool steps rendered in the browser.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export { esc };

/** Frequency bars for label_statistics_1. */
export function renderFrequencyBars(stats) {
  const rows = stats.frequency;
  const max = Math.max(...rows.map((r) => r.count), 1);
  const lw = 110, bw = 170, rh = 22;
  const h = rows.length * rh + 6;
  let s = `<svg width="${lw + bw + 70}" height="${h}" role="img" aria-label="label frequencies">`;
  rows.forEach((r, i) => {
    const y = i * rh + 3;
    const w = (r.count / max) * bw;
    s += `<text x="${lw - 6}" y="${y + 14}" text-anchor="end">${esc(r.label)}</text>`;
    s += `<rect x="${lw}" y="${y + 3}" width="${w}" height="${rh - 8}" rx="3" fill="#2563eb"/>`;
    s += `<text x="${lw + w + 4}" y="${y + 14}">${r.count} (${(r.fraction * 100).toFixed(0)}%)</text>`;
  });
  return s + "</svg>";
}

/** [tool translate] -> cooccurrence_view_1: a label × label matrix heatmap of co-occurrence counts. */
export function renderCooccurrenceView(stats) {
  const L = stats.labels, M = stats.cooccurrence, n = L.length;
  const cell = Math.max(18, Math.min(42, Math.floor(260 / Math.max(n, 1))));
  const pad = 100;
  let maxOff = 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) maxOff = Math.max(maxOff, M[i][j]);
  const W = pad + n * cell + 70, H = pad + n * cell + 4;
  let s = `<svg width="${W}" height="${H}" role="img" aria-label="label co-occurrence matrix">`;
  L.forEach((l, i) => {
    s += `<text x="${pad - 6}" y="${pad + i * cell + cell / 2 + 4}" text-anchor="end">${esc(l)}</text>`;
    s += `<text transform="translate(${pad + i * cell + cell / 2 + 4},${pad - 6}) rotate(-50)">${esc(l)}</text>`;
  });
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const v = M[i][j];
      const diag = i === j;
      const t = diag ? 0 : v / maxOff;
      const fill = diag ? "#e5e7eb" : `rgba(37,99,235,${0.08 + 0.85 * t})`;
      s += `<rect x="${pad + j * cell}" y="${pad + i * cell}" width="${cell - 1}" height="${cell - 1}" fill="${fill}"><title>${esc(L[i])} & ${esc(L[j])}: ${v}</title></rect>`;
      if (cell >= 26)
        s += `<text x="${pad + j * cell + cell / 2}" y="${pad + i * cell + cell / 2 + 4}" text-anchor="middle" style="fill:${t > 0.55 ? "#fff" : "#1d2330"}">${v}</text>`;
    }
  return s + "</svg>";
}

/** Polygon outline over an image of unit size (normalised coordinates). */
export function polygonSvg(polygon, color = "#22c55e") {
  if (!polygon || polygon.length < 3) return "";
  const pts = polygon.map(([x, y]) => `${x * 100},${y * 100}`).join(" ");
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${pts}" fill="none" stroke="${color}" stroke-width="1.2" vector-effect="non-scaling-stroke" stroke-dasharray="3 2"/></svg>`;
}
