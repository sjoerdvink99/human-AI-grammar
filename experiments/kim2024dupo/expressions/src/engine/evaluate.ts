// tool_2 evaluate / select: scores candidate designs and picks a diverse top-k.
import type { Design, Score, Suggestion } from '../types';
import { categoryAxis, titleText } from './rules';

type Spec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const statsCache = new WeakMap<object, Map<string, { categories: number; avgLabel: number; maxLabel: number }>>();

function fieldStats(design: Design, field: string | undefined, temporal: boolean) {
  if (!field) return { categories: 1, avgLabel: 4, maxLabel: 4 };
  let m = statsCache.get(design.data);
  if (!m) statsCache.set(design.data, (m = new Map()));
  const hit = m.get(field);
  if (hit) return hit;
  const values = [...new Set(design.data.rows.map((r) => String(r[field] ?? '')))];
  const lens = values.map((v) => (temporal ? 8 : v.length));
  const s = {
    categories: values.length,
    avgLabel: lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length),
    maxLabel: Math.max(0, ...lens),
  };
  m.set(field, s);
  return s;
}

/** Statistics of the category axis of a design. */
export function dataStats(design: Design) {
  const spec = design.spec as Spec;
  const cat = categoryAxis(spec);
  const ch = spec.encoding[cat];
  return fieldStats(design, ch?.field, ch?.type === 'temporal');
}

const CHAR_W = 6.2; // px per character at 11px font

/** P2/P3 · [tool_2 evaluate]: candidate design → score (0–100, higher is better). */
export function evaluateDesign(d: Design, changes: number): Score {
  const spec = d.spec as Spec;
  const enc = spec.encoding;
  const p: Record<string, number> = {};
  const totalW = spec.width as number; // autosize fit: width/height include axes and legend
  const totalH = spec.height as number;
  const fontScale = (spec.config?.axis?.labelFontSize ?? 11) / 11;
  const cw = CHAR_W * fontScale;
  const cat = categoryAxis(spec);
  const ch = enc[cat];
  const st = dataStats(d);
  // estimate the plot area left after axes and legend
  let W = totalW - 50;
  let H = totalH - 40;
  if (cat === 'y') W -= st.maxLabel * cw;
  else H -= Math.abs(ch?.axis?.labelAngle ?? 0) ? st.maxLabel * cw * 0.8 : 0;
  if (enc.color && enc.color.legend !== null) {
    const cs0 = fieldStats(d, enc.color.field, false);
    const orient = enc.color.legend?.orient ?? 'right';
    if (orient === 'left' || orient === 'right') W -= cs0.maxLabel * 6.2 + 40;
    else H -= 40;
  }
  W = Math.max(40, W);
  H = Math.max(40, H);
  let n = st.categories;
  const topN = (spec.transform ?? []).find((t: Spec) => typeof t.filter === 'string' && t.filter.includes('__rank'));
  if (topN) {
    const k = Number(topN.filter.split('<=')[1]);
    n = Math.min(n, k);
    p['data reduced'] = k <= 5 ? 16 : 9;
  }
  if (ch?.timeUnit === 'yearquarter') { n = Math.ceil(n / 3); p['data aggregated'] = 5; }
  if (ch?.timeUnit === 'year') { n = Math.ceil(n / 12); p['data aggregated'] = 11; }

  // category labels
  if (cat === 'x') {
    const angle = Math.abs(ch?.axis?.labelAngle ?? 0);
    if (ch?.type === 'temporal') {
      const ticks = ch?.axis?.tickCount ?? Math.min(n, W / 60);
      const need = ticks * (st.avgLabel * cw + 10) * (angle ? 0.45 : 1);
      p['label overlap'] = Math.max(0, need / W - 1) * 25;
      if (angle) p['rotated labels'] = 3;
      const perPoint = W / n;
      if (perPoint < 6) p['dense marks'] = Math.min(20, (6 - perPoint) * 4);
    } else {
      const slot = W / n;
      const need = angle === 0 ? st.avgLabel * cw + 4 : angle === 45 ? 11 * fontScale * 1.4 : 11 * fontScale + 2;
      p['label overlap'] = Math.min(40, Math.max(0, need / slot - 1) * 18);
      if (angle) {
        const drop = st.maxLabel * cw * (angle === 90 ? 1 : 0.71);
        p['rotated labels'] = (angle === 90 ? 6 : 4) + Math.max(0, drop / H - 0.25) * 30;
      }
      if (slot < 10) p['thin bars'] = Math.min(15, (10 - slot) * 2);
    }
  } else {
    const slot = H / n;
    if (slot < 14 * fontScale) p['label overlap'] = Math.min(40, (14 * fontScale / slot - 1) * 25);
    const labelW = st.maxLabel * cw;
    if (labelW > W * 0.35) p['label width'] = Math.min(20, (labelW / W - 0.35) * 40);
  }

  // legend
  if (enc.color) {
    const cs = fieldStats(d, enc.color.field, false);
    if (enc.color.legend === null) p['legend removed'] = 14;
    else {
      const orient = enc.color.legend?.orient ?? 'right';
      if (orient === 'left' || orient === 'right') {
        const lw = cs.maxLabel * 6.2 + 40;
        p['legend width'] = Math.min(25, Math.max(0, lw / totalW - 0.12) * 50);
      } else {
        const lw = cs.categories * (cs.avgLabel * 6.2 + 26);
        p['legend wraps'] = Math.max(0, lw / totalW - 1) * 6;
        p['legend placement'] = orient === 'top' ? 1 : 2;
      }
    }
  }

  // title
  if (!spec.title) p['title removed'] = 12;
  else {
    const fs = spec.title.fontSize ?? 16;
    const lines: string[] = Array.isArray(spec.title.text) ? spec.title.text : [spec.title.text ?? ''];
    const longest = Math.max(...lines.map((l) => l.length));
    const need = longest * fs * 0.55;
    p['title overflow'] = Math.min(25, Math.max(0, need / totalW - 1) * 30);
    if (lines.length > 1) p['title lines'] = (lines.length - 1) * 2;
    if (fs < 14) p['small title'] = 2;
    if (titleText(spec).length === 0) p['title removed'] = 12;
  }

  // layout: aspect & use of the screen
  const portrait = d.device.height > d.device.width;
  const aspect = totalW / totalH;
  if (portrait && aspect > 1.4) p['flat aspect'] = Math.min(18, (aspect - 1.4) * 10);
  if (!portrait && aspect < 1.2) p['tall aspect'] = Math.min(12, (1.2 - aspect) * 12);
  const used = (totalH + 40) / d.device.height;
  if (used > 1.02) p['vertical overflow'] = Math.min(25, (used - 1) * 50);
  if (portrait && used < 0.6) p['unused screen'] = (0.6 - used) * 15;

  // text size
  if (fontScale < 1) p['smaller text'] = 3;
  if (enc.x?.axis?.title === null || enc.y?.axis?.title === null) p['axis title removed'] = 5;
  if (enc.x?.axis?.format || enc.y?.axis?.format) p['compact numbers'] = 1;

  // preservation of the source design
  p['changes'] = changes * 2;

  for (const k of Object.keys(p)) if (p[k] <= 0.05) delete p[k]; else p[k] = Math.round(p[k] * 10) / 10;
  const total = Math.max(0, Math.round((100 - Object.values(p).reduce((a, b) => a + b, 0)) * 10) / 10);
  return { total, penalties: p };
}

function jaccard(a: string[], b: string[]) {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 1 : inter / union;
}

/** [tool_2 select]: scored candidates → diverse top-k. */
export function selectDiverseTopK(items: Suggestion[], k: number, maxSimilarity = 0.34): Suggestion[] {
  const sorted = [...items].sort((a, b) => b.score.total - a.score.total);
  const picked: Suggestion[] = [];
  for (const s of sorted) {
    if (picked.length >= k) break;
    if (picked.every((p) => jaccard(p.design.atoms, s.design.atoms) <= maxSimilarity)) picked.push(s);
  }
  for (const s of sorted) {
    if (picked.length >= k) break;
    if (!picked.includes(s)) picked.push(s);
  }
  return picked;
}
