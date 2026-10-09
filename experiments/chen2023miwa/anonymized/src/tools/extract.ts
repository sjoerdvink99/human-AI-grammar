// tool_1 extract: (r1 source chart, r2 dataset, r3* hints) -> r4 encoding table + r5 mark table.
import type { Channel, Dataset, EncodingHint, EncodingRow, EncodingTable, FieldType, MarkRow, MarkType, SvgDoc } from '../types';
import { CHANNELS } from '../types';
import { isNumeric, isTemporal } from './csv';
import { parseSvg, pickMarks } from './svg';

export interface ExtractResult {
  encodings: EncodingTable; // r4
  marks: MarkRow[]; // r5
  warnings: string[];
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function fieldType(values: string[]): FieldType {
  const vals = values.filter((v) => v !== '');
  if (vals.length && vals.every(isNumeric)) return 'quantitative';
  if (vals.length && vals.every(isTemporal)) return 'temporal';
  return 'nominal';
}

export function fitLine(xs: number[], ys: number[]): { a: number; b: number; r2: number } {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  const a = sxx ? sxy / sxx : 0;
  const b = my - a * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i] - (a * xs[i] + b)) ** 2;
  const r2 = syy ? 1 - sse / syy : sse < 1e-6 ? 1 : 0;
  return { a, b, r2 };
}

const unique = (vals: string[]) => Array.from(new Set(vals));
const median = (vals: number[]) => {
  const s = [...vals].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const mode = (vals: string[]) => {
  const counts = new Map<string, number>();
  vals.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#000000';
};

/** Which mark attribute carries a channel, given mark type and orientation. */
function attrFor(mark: MarkType, orientation: 'vertical' | 'horizontal', channel: Channel, type: FieldType): { get: (m: MarkRow) => number; baseline?: (m: MarkRow) => number; band?: boolean } {
  if (mark === 'bar') {
    if (orientation === 'vertical') {
      if (channel === 'x') return type === 'nominal' ? { get: (m) => m.x, band: true } : { get: (m) => m.cx };
      if (channel === 'y') return { get: (m) => m.y, baseline: (m) => m.y + m.height };
    } else {
      if (channel === 'y') return type === 'nominal' ? { get: (m) => m.y, band: true } : { get: (m) => m.cy };
      if (channel === 'x') return { get: (m) => m.x + m.width, baseline: (m) => m.x };
    }
    return { get: (m) => m.width };
  }
  if (channel === 'x') return { get: (m) => m.cx };
  if (channel === 'y') return { get: (m) => m.cy };
  return { get: (m) => m.r };
}

function constantRow(channel: Channel, marks: MarkRow[], mark: MarkType): EncodingRow {
  let value: string | number;
  if (channel === 'color') value = mode(marks.map((m) => m.fill));
  else if (channel === 'size') value = mark === 'point' ? round(median(marks.map((m) => m.r))) : mark === 'line' ? 2 : 0;
  else value = round(median(marks.map((m) => (channel === 'x' ? m.cx : m.cy))));
  return { channel, field: '', type: 'none', scale: 'constant', domain: [], range: [value], bandwidth: null, fit: null };
}

export function extract(svg: SvgDoc, dataset: Dataset, hints: EncodingHint[]): ExtractResult {
  const warnings: string[] = [];
  const parsed = parseSvg(svg);
  const found = pickMarks(parsed, dataset.rows.length);
  if (!found.length) throw new Error('No marks (rect, circle or path) were found in the chart.');
  const mark: MarkType = found[0].tag === 'circle' ? 'point' : found[0].tag === 'rect' ? 'bar' : 'line';
  if (found.length !== dataset.rows.length) {
    warnings.push(`The chart has ${found.length} ${mark} marks but the dataset has ${dataset.rows.length} rows; marks were bound to rows in order.`);
  }
  const n = Math.min(found.length, dataset.rows.length);
  const marks: MarkRow[] = found.slice(0, n).map((m, i) => ({ ...m, id: i, datum: dataset.rows[i] }));

  const spread = (vals: number[]) => Math.max(...vals) - Math.min(...vals);
  const orientation = mark === 'bar' && spread(marks.map((m) => m.width)) > spread(marks.map((m) => m.height)) ? 'horizontal' : 'vertical';

  const rows: EncodingRow[] = [];
  for (const channel of CHANNELS) {
    const hint = hints.find((h) => h.channel === channel && h.field);
    if (!hint) { rows.push(constantRow(channel, marks, mark)); continue; }
    if (!dataset.columns.includes(hint.field)) {
      warnings.push(`Field “${hint.field}” for ${channel} is not in the dataset.`);
      rows.push(constantRow(channel, marks, mark));
      continue;
    }
    const raw = marks.map((m) => m.datum[hint.field]);
    let type = fieldType(raw);
    if (channel === 'color') {
      const domain = unique(raw);
      const range = domain.map((v) => marks.find((m) => m.datum[hint.field] === v)!.fill);
      const consistent = marks.filter((m) => m.fill === range[domain.indexOf(m.datum[hint.field])]).length / marks.length;
      if (type === 'quantitative') type = 'nominal';
      rows.push({ channel, field: hint.field, type, scale: 'ordinal', domain, range, bandwidth: null, fit: round(consistent, 3) });
      continue;
    }
    const attr = attrFor(mark, orientation, channel, type);
    const px = marks.map(attr.get);
    if (type === 'nominal') {
      const domain = unique(raw);
      const pos = domain.map((v) => {
        const ps = marks.filter((m) => m.datum[hint.field] === v).map(attr.get);
        return ps.reduce((s, p) => s + p, 0) / ps.length;
      });
      const { a: step, b: r0, r2 } = fitLine(domain.map((_, i) => i), pos);
      if (attr.band) {
        const bw = median(marks.map((m) => (orientation === 'vertical' ? m.width : m.height)));
        rows.push({ channel, field: hint.field, type, scale: 'band', domain, range: [round(r0), round(r0 + domain.length * step)], bandwidth: round(bw), fit: round(r2, 4) });
      } else {
        rows.push({ channel, field: hint.field, type, scale: 'point', domain, range: [round(r0), round(r0 + (domain.length - 1) * step)], bandwidth: null, fit: round(r2, 4) });
      }
      continue;
    }
    const values = raw.map((v) => (type === 'temporal' ? Date.parse(v) : Number(v)));
    const lo = Math.min(...values), hi = Math.max(...values);
    const transforms: { scale: EncodingRow['scale']; f: (v: number) => number }[] =
      type === 'temporal' ? [{ scale: 'time', f: (v) => v }]
        : attr.baseline ? [{ scale: 'linear', f: (v) => v }]
          : [{ scale: 'linear', f: (v) => v }, { scale: 'sqrt', f: Math.sqrt }, ...(lo > 0 ? [{ scale: 'log' as const, f: Math.log }] : [])];
    const fits = transforms.map((t) => ({ ...t, ...fitLine(values.map(t.f), px) }));
    const best = fits.reduce((p, c) => (c.r2 > p.r2 + 1e-4 ? c : p));
    let d0 = lo;
    if (attr.baseline) {
      const base = median(marks.map(attr.baseline));
      if (Math.abs(best.b - base) <= 1.5) d0 = 0;
      else warnings.push(`The ${channel} bars do not start at a zero baseline (baseline at ${round(base)}px).`);
    }
    const at = (v: number) => round(best.a * best.f(v) + best.b);
    const domain = type === 'temporal'
      ? [raw[values.indexOf(lo)], raw[values.indexOf(hi)]]
      : [round(d0, 4), round(hi, 4)];
    rows.push({ channel, field: hint.field, type, scale: best.scale, domain, range: [at(d0), at(hi)], bandwidth: null, fit: round(best.r2, 4) });
    if (best.r2 < 0.98) warnings.push(`The ${channel} mapping of “${hint.field}” fits poorly (R² = ${round(best.r2, 3)}); check the hint.`);
  }

  return { encodings: { mark, orientation, width: parsed.width, height: parsed.height, rows }, marks, warnings };
}
