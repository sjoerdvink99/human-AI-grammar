// tool_5 evaluate: compare the reproduced marks (r5_2) against the source chart (r1) -> r15.
import type { FidelityReport, MarkRow, SvgDoc } from '../types';
import { parseSvg } from './svg';

const TOL = 1; // px
const r1 = (v: number) => Math.round(v * 10) / 10;

function normColor(c: string): string {
  const s = c.trim().toLowerCase();
  const named: Record<string, string> = { steelblue: '#4682b4', black: '#000000', red: '#ff0000', blue: '#0000ff', green: '#008000', orange: '#ffa500', white: '#ffffff', gray: '#808080', grey: '#808080' };
  if (named[s]) return named[s];
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + s.slice(1).split('').map((ch) => ch + ch).join('');
  return s;
}

export function evaluateFidelity(source: SvgDoc, reproduced: MarkRow[], labelOf?: (i: number) => string): FidelityReport {
  const parsed = parseSvg(source);
  const tag = reproduced[0]?.tag;
  const original = tag ? parsed.groups[tag] : [];
  const word = tag === 'rect' ? 'bars' : tag === 'circle' ? 'dots' : 'line vertices';
  if (!reproduced.length) {
    return { verdict: 'mismatch', summary: 'The program drew no marks, so nothing could be compared with the source chart.', details: [] };
  }
  if (!original.length) {
    return { verdict: 'mismatch', summary: `The program drew ${word}, but the source chart contains no marks of that kind.`, details: [] };
  }
  const details: string[] = [];
  if (original.length !== reproduced.length) {
    details.push(`The source chart has ${original.length} ${word}; the reproduction has ${reproduced.length}.`);
  }
  const n = Math.min(original.length, reproduced.length);
  let good = 0;
  let totalErr = 0;
  let colorMisses = 0;
  for (let i = 0; i < n; i++) {
    const a = original[i], b = reproduced[i];
    const name = labelOf?.(i) ?? `#${i + 1}`;
    const diffs: string[] = [];
    const cmp = (label: string, va: number, vb: number) => {
      const d = vb - va;
      if (!Number.isFinite(d)) { diffs.push(`${label} is not a valid number`); return; }
      totalErr += Math.abs(d);
      if (Math.abs(d) > TOL) diffs.push(`${label} ${d > 0 ? '+' : ''}${r1(d)} px`);
    };
    if (tag === 'rect') { cmp('x', a.x, b.x); cmp('y', a.y, b.y); cmp('width', a.width, b.width); cmp('height', a.height, b.height); }
    else if (tag === 'circle') { cmp('x', a.cx, b.cx); cmp('y', a.cy, b.cy); cmp('radius', a.r, b.r); }
    else { cmp('x', a.cx, b.cx); cmp('y', a.cy, b.cy); }
    if (normColor(a.fill) !== normColor(b.fill)) { diffs.push(`color ${b.fill} instead of ${a.fill}`); colorMisses++; }
    if (diffs.length) details.push(`${name}: ${diffs.join(', ')}.`);
    else good++;
  }
  const meanErr = totalErr / Math.max(1, n);
  const verdict: FidelityReport['verdict'] = good === n && original.length === reproduced.length ? 'match' : good >= n / 2 ? 'partial' : 'mismatch';
  const summary =
    verdict === 'match'
      ? `The reproduction matches the source chart: all ${n} ${word} are within ${TOL} px and have the same colors (mean deviation ${r1(meanErr)} px per mark).`
      : `${good} of ${original.length} ${word} match the source chart within ${TOL} px${colorMisses ? `; ${colorMisses} differ in color` : ''}. Mean deviation is ${r1(meanErr)} px per mark.`;
  return { verdict, summary, details: details.slice(0, 30) };
}
