// Deterministic tool steps (tool_1 … tool_4) of the design.
import type {
  Anchor, Annotation, Brush, ChartSpec, Fact, FactType, Row, Segment, SelectionKind, Suggestion,
} from './types';

// ---------- helpers ----------

export function xOf(row: Row, spec: ChartSpec): number {
  const v = row[spec.xField];
  if (spec.xType === 'temporal') return typeof v === 'number' ? v : Date.parse(String(v));
  return Number(v);
}
export function yOf(row: Row, spec: ChartSpec): number {
  return Number(row[spec.yField]);
}
export function seriesOf(row: Row, spec: ChartSpec): string | null {
  return spec.seriesField ? String(row[spec.seriesField]) : null;
}

export function formatX(x: number, spec: ChartSpec): string {
  if (spec.xType !== 'temporal') return formatNum(x);
  const d = new Date(x);
  if (d.getUTCDate() === 1) {
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
export function formatNum(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return n.toLocaleString('en-US', { maximumFractionDigits: digits });
}

function groupBySeries(rows: Row[], spec: ChartSpec): Map<string | null, Row[]> {
  const m = new Map<string | null, Row[]>();
  for (const r of rows) {
    const s = seriesOf(r, spec);
    if (!m.has(s)) m.set(s, []);
    m.get(s)!.push(r);
  }
  for (const list of m.values()) list.sort((a, b) => xOf(a, spec) - xOf(b, spec));
  return m;
}
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const std = (a: number[]) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
};
const seriesName = (s: string | null, spec: ChartSpec) => s ?? spec.yField;

export function dataExtent(spec: ChartSpec) {
  const xs = spec.rows.map((r) => xOf(r, spec));
  const ys = spec.rows.map((r) => yOf(r, spec));
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// ---------- process 1 ----------

/** tool_1 assign: (r2 + r3) -> r4. Classifies the brush as point, span (full height) or box. */
export function assignSelectionKind(spec: ChartSpec, brush: Brush): SelectionKind {
  const xs = new Set(
    spec.rows.map((r) => xOf(r, spec)).filter((x) => x >= brush.x0 && x <= brush.x1),
  );
  if (xs.size <= 1) return 'point';
  const ext = dataExtent(spec);
  const coversY = brush.y0 <= ext.y0 + (ext.y1 - ext.y0) * 0.05 && brush.y1 >= ext.y1 - (ext.y1 - ext.y0) * 0.05;
  return coversY ? 'span' : 'box';
}

/** tool_1 select: (r2 + r3 + r4) -> r5. The rows of the data the brush refers to. */
export function selectRows(spec: ChartSpec, brush: Brush, kind: SelectionKind): Row[] {
  if (kind === 'point') {
    const cx = (brush.x0 + brush.x1) / 2;
    let best = Infinity;
    for (const r of spec.rows) best = Math.min(best, Math.abs(xOf(r, spec) - cx));
    return spec.rows.filter((r) => Math.abs(xOf(r, spec) - cx) === best);
  }
  return spec.rows.filter((r) => {
    const x = xOf(r, spec);
    if (x < brush.x0 || x > brush.x1) return false;
    if (kind === 'box') {
      const y = yOf(r, spec);
      return y >= brush.y0 && y <= brush.y1;
    }
    return true;
  });
}

/** tool_2 select: (r2 + r3 + r5) -> r6*. Which kinds of fact apply to the selected rows. */
export function selectFactTypes(spec: ChartSpec, rows: Row[]): FactType[] {
  if (rows.length === 0) return [];
  const groups = groupBySeries(rows, spec);
  const maxLen = Math.max(...[...groups.values()].map((g) => g.length));
  const types: FactType[] = [];
  if (maxLen === 1) {
    types.push('value');
  } else {
    types.push('extreme');
    if (maxLen >= 3) types.push('trend');
    types.push('change');
    if (maxLen >= 6 && [...groups.values()].some((g) => outliersOf(g, spec).length > 0)) types.push('outlier');
  }
  if (groups.size >= 2) types.push('comparison');
  return types;
}

function outliersOf(g: Row[], spec: ChartSpec): Row[] {
  if (g.length < 6) return [];
  // Residuals from a linear fit, so a steady trend is not mistaken for outliers.
  const xs = g.map((r) => xOf(r, spec));
  const ys = g.map((r) => yOf(r, spec));
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  const slope = den === 0 ? 0 : num / den;
  const res = ys.map((y, i) => y - (my + slope * (xs[i] - mx)));
  const s = std(res);
  if (s === 0) return [];
  return g.filter((_, i) => Math.abs(res[i]) / s > 2.5);
}

let factCounter = 0;
const nextFactId = () => `f${++factCounter}`;

/** tool_2 extract: (r2 + r5 + r6*) -> r7*. Computes one or more facts per applicable type. */
export function extractFacts(spec: ChartSpec, rows: Row[], types: FactType[], maxFacts = 6): Fact[] {
  const groups = groupBySeries(rows, spec);
  // Keep the series with the largest values first, at most four.
  const series = [...groups.entries()]
    .sort((a, b) => mean(b[1].map((r) => yOf(r, spec))) - mean(a[1].map((r) => yOf(r, spec))))
    .slice(0, 4);
  const facts: Fact[] = [];
  const at = (r: Row) => ({ x: xOf(r, spec), y: yOf(r, spec), series: seriesOf(r, spec) });

  for (const type of types) {
    if (type === 'comparison') {
      if (series.length < 2) continue;
      const [hiS, hi] = series[0];
      const [loS, lo] = series[series.length - 1];
      const hm = mean(hi.map((r) => yOf(r, spec)));
      const lm = mean(lo.map((r) => yOf(r, spec)));
      const mid = hi[Math.floor(hi.length / 2)];
      facts.push({
        id: nextFactId(), type, series: hiS,
        x0: xOf(hi[0], spec), x1: xOf(hi[hi.length - 1], spec),
        values: { higher: seriesName(hiS, spec), lower: seriesName(loS, spec), higherMean: hm, lowerMean: lm, difference: hm - lm },
        anchor: at(mid),
      });
      continue;
    }
    for (const [s, g] of series) {
      const ys = g.map((r) => yOf(r, spec));
      const first = g[0];
      const last = g[g.length - 1];
      const base = { series: s, x0: xOf(first, spec), x1: xOf(last, spec) };
      if (type === 'value') {
        facts.push({ id: nextFactId(), type, ...base, values: { value: ys[0] }, anchor: at(first) });
      } else if (type === 'extreme') {
        const maxR = g[ys.indexOf(Math.max(...ys))];
        const minR = g[ys.indexOf(Math.min(...ys))];
        facts.push({ id: nextFactId(), type, ...base, values: { kind: 'highest', value: yOf(maxR, spec), at: xOf(maxR, spec) }, anchor: at(maxR) });
        if (series.length <= 2) {
          facts.push({ id: nextFactId(), type, ...base, values: { kind: 'lowest', value: yOf(minR, spec), at: xOf(minR, spec) }, anchor: at(minR) });
        }
      } else if (type === 'trend') {
        const xs = g.map((r) => xOf(r, spec));
        const mx = mean(xs);
        const my = mean(ys);
        let num = 0;
        let den = 0;
        xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
        const slope = den === 0 ? 0 : num / den;
        const totalFit = slope * (xs[xs.length - 1] - xs[0]);
        const range = Math.max(...ys) - Math.min(...ys) || 1;
        const rel = totalFit / range;
        const direction = rel > 0.25 ? 'upward' : rel < -0.25 ? 'downward' : 'flat';
        facts.push({ id: nextFactId(), type, ...base, values: { direction, fittedChange: totalFit }, anchor: at(g[Math.floor(g.length / 2)]) });
      } else if (type === 'change') {
        const a = ys[0];
        const b = ys[ys.length - 1];
        const pct = a !== 0 ? ((b - a) / Math.abs(a)) * 100 : NaN;
        facts.push({ id: nextFactId(), type, ...base, values: { from: a, to: b, change: b - a, percent: pct }, anchor: at(last) });
      } else if (type === 'outlier') {
        for (const r of outliersOf(g, spec).slice(0, 2)) {
          facts.push({ id: nextFactId(), type, ...base, values: { value: yOf(r, spec), at: xOf(r, spec), typical: mean(ys) }, anchor: at(r) });
        }
      }
    }
  }
  // Interleave fact types so a small budget still covers every applicable type.
  const byType = types.map((t) => facts.filter((f) => f.type === t));
  const picked: Fact[] = [];
  for (let i = 0; picked.length < maxFacts && byType.some((l) => i < l.length); i++) {
    for (const l of byType) if (i < l.length && picked.length < maxFacts) picked.push(l[i]);
  }
  return picked;
}

// ---------- tags that carry anchors through language steps ----------

/** A tag is ⟦id@x,y,series⟧. Language steps keep it so tool_4 can re-anchor sentences. */
export function tagOf(f: Pick<Fact, 'id' | 'type' | 'anchor' | 'x0' | 'x1'>): string {
  const s = f.anchor.series === null ? '' : encodeURIComponent(f.anchor.series);
  return `⟦${f.id}:${f.type}@${f.anchor.x},${f.anchor.y},${s};${f.x0},${f.x1}⟧`;
}
const TAG_RE = /⟦([^:⟧]+):([a-z]+)@([-\d.eE]+),([-\d.eE]+),([^;⟧]*);([-\d.eE]+),([-\d.eE]+)⟧/g;

export interface ParsedTag { id: string; type: FactType; x: number; y: number; series: string | null; x0: number; x1: number }
export function parseTags(text: string): ParsedTag[] {
  return [...text.matchAll(TAG_RE)].map((m) => ({
    id: m[1], type: m[2] as FactType, x: Number(m[3]), y: Number(m[4]),
    series: m[5] === '' ? null : decodeURIComponent(m[5]), x0: Number(m[6]), x1: Number(m[7]),
  }));
}
export function stripTags(text: string): string {
  return text.replace(TAG_RE, '').replace(/\s+([.,;:!?])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}

/** tool_3 translate: r7* -> r8* (and r13* -> r14*). One template sentence per fact, tagged. */
export function translateFacts(facts: Fact[], spec: ChartSpec): string[] {
  const y = spec.yField;
  const fx = (x: number) => formatX(x, spec);
  return facts.map((f) => {
    const name = seriesName(f.series, spec);
    const v = f.values;
    const range = `between ${fx(f.x0)} and ${fx(f.x1)}`;
    let s: string;
    switch (f.type) {
      case 'value':
        s = `At ${fx(f.x0)}, ${name} had a ${y} of ${formatNum(Number(v.value))}.`;
        break;
      case 'extreme':
        s = `The ${v.kind} ${y} of ${name} ${range} was ${formatNum(Number(v.value))}, at ${fx(Number(v.at))}.`;
        break;
      case 'trend':
        s = v.direction === 'flat'
          ? `${name} stayed roughly flat ${range}.`
          : `${name} shows ${v.direction === 'upward' ? 'an' : 'a'} ${v.direction} trend ${range} (fitted change ${formatNum(Number(v.fittedChange))}).`;
        break;
      case 'change': {
        const pct = Number(v.percent);
        const pctText = Number.isFinite(pct) ? ` (${pct >= 0 ? '+' : ''}${formatNum(pct)}%)` : '';
        s = `${name} went from ${formatNum(Number(v.from))} to ${formatNum(Number(v.to))} ${range}${pctText}.`;
        break;
      }
      case 'comparison':
        s = `${range}, ${v.higher} averaged ${formatNum(Number(v.higherMean))}, ${formatNum(Number(v.difference))} more than ${v.lower} (${formatNum(Number(v.lowerMean))}).`;
        break;
      case 'outlier':
        s = `${name} had an unusual ${y} of ${formatNum(Number(v.value))} at ${fx(Number(v.at))}, against a typical ${formatNum(Number(v.typical))}.`;
        break;
    }
    if (f.values.reason) s = `${reasonPrefix(String(f.values.reason))}${s}`;
    return `${s} ${tagOf(f)}`;
  });
}

function reasonPrefix(reason: string): string {
  switch (reason) {
    case 'same-range-other-series': return 'Over the same period, ';
    case 'similar-shape': return `A similar pattern: `;
    case 'largest-change': return 'Largest change elsewhere: ';
    case 'global-extreme': return 'Across the whole chart, ';
    default: return '';
  }
}

/**
 * Splits a caption into chunks, one per tag: each chunk is the text up to and including a tag.
 * Text after the last tag becomes untagged chunks (split on sentence ends that are not decimals).
 */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(TAG_RE)) {
    const end = m.index! + m[0].length;
    const chunk = text.slice(last, end).trim();
    if (stripTags(chunk)) out.push(chunk);
    else if (out.length) out[out.length - 1] += ' ' + chunk; // a tag on its own joins the previous chunk
    last = end;
  }
  const rest = text.slice(last).trim();
  if (rest) out.push(...rest.split(/(?<=[.!?])\s+(?=[A-Z])/).map((t) => t.trim()).filter(Boolean));
  return out;
}

let annCounter = 0;
/** tool_4 compose: (r3 + r9) -> r9 + r10* + r11*. Each tagged sentence becomes an anchored annotation. */
export function composeAnnotations(rawCaption: string, brush: Brush, insightId: string): { anchors: Anchor[]; annotations: Annotation[] } {
  const anchors: Anchor[] = [];
  const annotations: Annotation[] = [];
  const sentences = splitSentences(rawCaption);
  for (const sentence of sentences) {
    const tags = parseTags(sentence);
    const text = stripTags(sentence);
    if (!text) continue;
    const id = `a${Date.now().toString(36)}${++annCounter}`;
    // Untagged sentences (model additions) are anchored at the centre of the brush (r3).
    const t = tags[0];
    const anchor: Anchor = t
      ? { id: `p_${id}`, x: t.x, y: t.y, series: t.series }
      : { id: `p_${id}`, x: (brush.x0 + brush.x1) / 2, y: (brush.y0 + brush.y1) / 2, series: null };
    anchors.push(anchor);
    const k = annotations.length;
    annotations.push({
      id, text, factType: t ? t.type : 'note', anchorId: anchor.id, insightId,
      dx: k % 2 === 0 ? 24 : -24, dy: -40 - (k % 3) * 28,
    });
  }
  return { anchors, annotations };
}

// ---------- process 2 ----------

let segCounter = 0;
/** tool_2 expand: (r2 + r3 + r5) -> r12*. Finds parts of the chart related to the selection. */
export function expandSegments(spec: ChartSpec, brush: Brush, rows: Row[], max = 5): Segment[] {
  const all = groupBySeries(spec.rows, spec);
  const sel = groupBySeries(rows, spec);
  const out: Segment[] = [];
  const xsSel = rows.map((r) => xOf(r, spec));
  const sx0 = Math.min(...xsSel, brush.x0);
  const sx1 = Math.max(...xsSel, brush.x1);
  const overlaps = (a0: number, a1: number) => a0 <= sx1 && a1 >= sx0;
  const seg = (series: string | null, x0: number, x1: number, reason: Segment['reason']): Segment =>
    ({ id: `s${++segCounter}`, series, x0, x1, reason });

  // (a) Same x-range in series not part of the selection.
  for (const [s, g] of all) {
    if (sel.has(s)) continue;
    const inRange = g.filter((r) => { const x = xOf(r, spec); return x >= sx0 && x <= sx1; });
    if (inRange.length >= 2) out.push(seg(s, sx0, sx1, 'same-range-other-series'));
    if (out.length >= 2) break;
  }

  // (b) Windows elsewhere with the most similar shape to the selected series.
  const [refS, ref] = [...sel.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? [null, []];
  const n = ref.length;
  if (n >= 3) {
    const refY = normalize(ref.map((r) => yOf(r, spec)));
    const cands: { s: string | null; x0: number; x1: number; score: number }[] = [];
    for (const [s, g] of all) {
      for (let i = 0; i + n <= g.length; i++) {
        const w = g.slice(i, i + n);
        const x0 = xOf(w[0], spec);
        const x1 = xOf(w[n - 1], spec);
        if (s === refS && overlaps(x0, x1)) continue;
        const score = corr(refY, normalize(w.map((r) => yOf(r, spec))));
        cands.push({ s, x0, x1, score });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const picked: typeof cands = [];
    for (const c of cands) {
      if (c.score < 0.6) break;
      if (picked.some((p) => p.s === c.s && p.x0 <= c.x1 && p.x1 >= c.x0)) continue;
      picked.push(c);
      if (picked.length >= 2) break;
    }
    for (const p of picked) out.push(seg(p.s, p.x0, p.x1, 'similar-shape'));

    // (c) Window of the same length with the largest absolute change, outside the selection.
    let best: { s: string | null; x0: number; x1: number; d: number } | null = null;
    for (const [s, g] of all) {
      for (let i = 0; i + n <= g.length; i++) {
        const x0 = xOf(g[i], spec);
        const x1 = xOf(g[i + n - 1], spec);
        if (overlaps(x0, x1)) continue;
        const d = Math.abs(yOf(g[i + n - 1], spec) - yOf(g[i], spec));
        if (!best || d > best.d) best = { s, x0, x1, d };
      }
    }
    if (best) out.push(seg(best.s, best.x0, best.x1, 'largest-change'));
  }

  // (d) The global maximum, if it lies outside the selection.
  let top: Row | null = null;
  for (const r of spec.rows) if (!top || yOf(r, spec) > yOf(top, spec)) top = r;
  if (top && !overlaps(xOf(top, spec), xOf(top, spec))) {
    out.push(seg(seriesOf(top, spec), xOf(top, spec), xOf(top, spec), 'global-extreme'));
  }
  return out.slice(0, max);
}

function normalize(a: number[]): number[] {
  const m = mean(a);
  const s = std(a) || 1;
  return a.map((v) => (v - m) / s);
}
function corr(a: number[], b: number[]): number {
  return mean(a.map((v, i) => v * b[i]));
}

/** tool_2 extract: r12* -> r13*. One fact per related segment. */
export function extractSegmentFacts(spec: ChartSpec, segments: Segment[]): Fact[] {
  return segments.map((sg): Fact => {
    const g = spec.rows
      .filter((r) => seriesOf(r, spec) === sg.series)
      .filter((r) => { const x = xOf(r, spec); return x >= sg.x0 && x <= sg.x1; })
      .sort((a, b) => xOf(a, spec) - xOf(b, spec));
    const ys = g.map((r) => yOf(r, spec));
    const at = (r: Row) => ({ x: xOf(r, spec), y: yOf(r, spec), series: sg.series });
    if (sg.reason === 'global-extreme' || g.length < 2) {
      const r = g[ys.indexOf(Math.max(...ys))] ?? g[0];
      return {
        id: sg.id, type: 'extreme', series: sg.series, x0: sg.x0, x1: sg.x1,
        values: { kind: 'highest', value: yOf(r, spec), at: xOf(r, spec), reason: sg.reason }, anchor: at(r),
      };
    }
    const a = ys[0];
    const b = ys[ys.length - 1];
    return {
      id: sg.id, type: 'change', series: sg.series, x0: sg.x0, x1: sg.x1,
      values: { from: a, to: b, change: b - a, percent: a !== 0 ? ((b - a) / Math.abs(a)) * 100 : NaN, reason: sg.reason },
      anchor: at(g[g.length - 1]),
    };
  });
}

/** tool_4 compose: r15* -> r16*. Turns each rewritten text into a suggestion record. */
export function composeSuggestions(texts: string[]): Suggestion[] {
  return texts.flatMap((t) => {
    const tag = parseTags(t)[0];
    if (!tag) return [];
    return [{
      id: `g_${tag.id}`, text: stripTags(t), factType: tag.type,
      range: { series: tag.series, x0: tag.x0, x1: tag.x1 },
      anchor: { x: tag.x, y: tag.y, series: tag.series },
    }];
  });
}
