// [tool_2 evaluate] and [tool_2 select]: rank designs by insight preservation and graphical density.
import type { Dataset, Design, Device, Score, Suggestion } from '../types';
import { avgLabelLength, categoryCount, seriesCount, xValues } from '../render/dataUtils';
import { isSmall } from '../data/devices';

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

/** Rough plot-area estimate for a design rendered at its own width/height. */
export function plotArea(d: Design, data: Dataset) {
  const L = avgLabelLength(d, data);
  const catLabelPx = Math.min(d.axisX.labelLimit || 999, L * 6.2 * (d.axisX.labelFontSize / 11));
  const legendSide = d.color && d.legend.visible && (d.legend.orient === 'right' || d.legend.orient === 'left');
  const legendTB = d.color && d.legend.visible && !legendSide;
  let w = d.width - (legendSide ? 95 : 0) - 16;
  let h = d.height - 16 - (d.title.visible ? d.title.fontSize + 10 : 0) - (d.subtitle ? 16 : 0) - (legendTB ? 34 : 0);
  // category axis
  if (d.transposed) w -= d.axisX.visible ? catLabelPx + (d.axisX.titleVisible ? 16 : 0) + 6 : 0;
  else h -= d.axisX.visible ? (d.axisX.labelAngle === 0 ? 16 : catLabelPx) + (d.axisX.titleVisible ? 16 : 0) + 6 : 0;
  // measure axis
  if (d.transposed) h -= d.axisY.visible ? 20 + (d.axisY.titleVisible ? 16 : 0) : 0;
  else w -= d.axisY.visible ? 36 + (d.axisY.titleVisible ? 16 : 0) : 0;
  if (d.directLabels && d.color && d.chartType === 'line') w -= 50;
  return { w: Math.max(10, w), h: Math.max(10, h), catLabelPx };
}

export function scoreDesign(d: Design, source: Design, data: Dataset, device: Device): Score {
  const notes: string[] = [];
  // ---------- insight preservation ----------
  let p = 1;
  const total = xValues(source, data).length;
  const n = categoryCount(d, data);
  if (n < total && d.dataFilter.topN) {
    const lost = 1 - n / total;
    p -= lost * 0.45;
    notes.push(`shows ${n}/${total} categories`);
  }
  const visibleSrc = source.annotations.filter((a) => a.visible).length;
  const visible = d.annotations.filter((a) => a.visible).length;
  if (visible < visibleSrc) {
    if (d.subtitle) {
      p -= 0.05;
      notes.push('annotations moved to caption');
    } else {
      p -= Math.min(0.3, 0.15 * (visibleSrc - visible));
      notes.push('annotation removed');
    }
  }
  if (source.color && source.legend.visible && !d.legend.visible) {
    p -= d.directLabels ? 0.03 : 0.3;
  }
  if (d.chartType !== source.chartType) {
    p -= 0.1;
    notes.push(`changed to ${d.chartType}`);
  }
  if (d.transposed !== source.transposed) p -= 0.05;
  if (!d.axisX.visible || !d.axisY.visible) p -= 0.1;
  if (source.axisY.titleVisible && !d.axisY.titleVisible) p -= 0.04;
  if (d.axisX.labelLimit > 0 && avgLabelLength(d, data) * 6 > d.axisX.labelLimit) {
    p -= 0.04;
    notes.push('labels truncated');
  }
  if (d.tooltip && !source.tooltip) p += 0.03;
  if (d.directLabels && !d.color) p += 0.02;

  // ---------- graphical density ----------
  const { w, h, catLabelPx } = plotArea(d, data);
  const marks = n * seriesCount(d, data);
  const perMark = (w * h) / Math.max(1, marks);
  const markDensity = clamp(1 - perMark / 2500);
  const catLen = d.transposed ? h : w;
  const isCat = d.x.type !== 'quantitative' && d.x.type !== 'temporal';
  const need = d.transposed || d.axisX.labelAngle !== 0 ? d.axisX.labelFontSize * 1.4 : catLabelPx + 4;
  const ratio = isCat ? (n * need) / catLen : (Math.min(n, 8) * 50) / catLen;
  const overlap = clamp((ratio - 0.8) / 1.2);
  if (overlap > 0.2) notes.push('labels overlap');
  let dens = 0.4 * markDensity + 0.4 * overlap;
  if (isSmall(device) && d.color && d.legend.visible && (d.legend.orient === 'right' || d.legend.orient === 'left')) {
    dens += 0.25;
    notes.push('side legend squeezes plot');
  }
  for (const a of d.annotations.filter((a) => a.visible)) {
    const tw = a.text.length * a.fontSize * 0.55;
    if (tw > w * 0.6) dens += 0.1;
    if (a.connector && isSmall(device)) dens += 0.03;
  }
  if (w < 120 || h < 100) {
    dens += 0.3;
    notes.push('plot area very small');
  }
  if (d.directLabels && !d.color && n > 12) dens += 0.15;
  if (d.axisX.grid || d.axisY.grid) dens += isSmall(device) ? 0.04 : 0.01;
  if (d.title.visible && d.title.text.length * d.title.fontSize * 0.55 > d.width) dens += 0.08;

  const preservation = clamp(p);
  const density = clamp(1 - Math.exp(-1.3 * dens));
  return { preservation, density, total: 0.55 * preservation + 0.45 * (1 - density), notes };
}

/** Keep the top-k distinct designs, trading score against diversity (shared transformations are penalized). */
export function selectTop(cands: Suggestion[], k: number, diversity = 0.08): Suggestion[] {
  const seen = new Set<string>();
  const pool = [...cands].sort((a, b) => b.score.total - a.score.total).filter((c) => {
    const key = JSON.stringify(c.design);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const jaccard = (a: string[], b: string[]) => {
    const A = new Set(a);
    const inter = b.filter((x) => A.has(x)).length;
    return inter / Math.max(1, new Set([...a, ...b]).size);
  };
  const out: Suggestion[] = [];
  while (out.length < k && pool.length) {
    let best = 0;
    let bestVal = -Infinity;
    pool.forEach((c, i) => {
      const sim = out.length ? Math.max(...out.map((o) => jaccard(o.atoms, c.atoms))) : 0;
      const v = c.score.total - diversity * sim;
      if (v > bestVal) {
        bestVal = v;
        best = i;
      }
    });
    out.push(pool.splice(best, 1)[0]);
  }
  return out;
}
