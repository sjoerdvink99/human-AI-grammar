// The small chart library that generated programs (r6) are executed against by tool_4.
// Every scale is a callable with introspection (type, domain, range, invert) so that the
// step runner can report its state as part of the execution record (r13).

export type Value = string | number;

export interface Scale {
  (v: Value): number | string;
  type: string;
  domain(): Value[];
  range(): Value[];
  bandwidth(): number;
  ticks(n?: number): Value[];
  invert(px: number | string): Value;
  format(v: Value): string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v * 1e9) / 1e9);
  return out;
}

const fmtNum = (v: Value) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v));

function continuous(type: string, domain: Value[], range: number[], fwd: (v: number) => number, back: (v: number) => number, toNum: (v: Value) => number): Scale {
  const [d0, d1] = domain.map(toNum);
  const [r0, r1] = range;
  const t0 = fwd(d0), t1 = fwd(d1);
  const f = ((v: Value) => r0 + ((fwd(toNum(v)) - t0) / (t1 - t0 || 1)) * (r1 - r0)) as Scale;
  f.type = type;
  f.domain = () => domain.slice();
  f.range = () => range.slice();
  f.bandwidth = () => 0;
  f.invert = (px) => back(t0 + ((Number(px) - r0) / (r1 - r0 || 1)) * (t1 - t0));
  f.ticks = (n = 5) => {
    if (type === 'time') {
      const out: number[] = [];
      const s = new Date(d0), e = new Date(d1);
      for (let d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1)); d <= e; d.setUTCMonth(d.getUTCMonth() + 2)) {
        if (d.getTime() >= d0) out.push(d.getTime());
      }
      return out;
    }
    return niceTicks(Math.min(d0, d1), Math.max(d0, d1), n);
  };
  f.format = (v) => (type === 'time' ? MONTHS[new Date(Number(v)).getUTCMonth()] : fmtNum(v));
  return f;
}

const toNum = (v: Value) => Number(v);
const toTime = (v: Value) => (typeof v === 'number' ? v : Date.parse(v));

export function scaleLinear(domain: number[], range: number[]): Scale {
  return continuous('linear', domain, range, (v) => v, (v) => v, toNum);
}
export function scaleSqrt(domain: number[], range: number[]): Scale {
  return continuous('sqrt', domain, range, Math.sqrt, (v) => v * v, toNum);
}
export function scaleLog(domain: number[], range: number[]): Scale {
  return continuous('log', domain, range, Math.log, Math.exp, toNum);
}
export function scaleTime(domain: Value[], range: number[]): Scale {
  return continuous('time', domain, range, (v) => v, (v) => v, toTime);
}

function discrete(type: string, domain: Value[], range: number[], pos: (i: number) => number, bw: number): Scale {
  const index = new Map(domain.map((d, i) => [String(d), i]));
  const f = ((v: Value) => pos(index.get(String(v)) ?? NaN)) as Scale;
  f.type = type;
  f.domain = () => domain.slice();
  f.range = () => range.slice();
  f.bandwidth = () => bw;
  f.ticks = () => domain.slice();
  f.format = (v) => String(v);
  f.invert = (px) => {
    let best = 0, dist = Infinity;
    domain.forEach((_, i) => {
      const d = Math.abs(pos(i) - Number(px));
      if (d < dist) { dist = d; best = i; }
    });
    return domain[best];
  };
  return f;
}

/** Band scale: category i starts at range[0] + i * step, step = extent / n. */
export function scaleBand(domain: Value[], range: number[], bandwidth: number): Scale {
  const step = (range[1] - range[0]) / Math.max(1, domain.length);
  return discrete('band', domain, range, (i) => range[0] + i * step, bandwidth);
}
/** Point scale: categories evenly spread from range[0] to range[1]. */
export function scalePoint(domain: Value[], range: number[]): Scale {
  const step = (range[1] - range[0]) / Math.max(1, domain.length - 1);
  return discrete('point', domain, range, (i) => range[0] + i * step, 0);
}
export function scaleOrdinal(domain: Value[], range: string[]): Scale {
  const index = new Map(domain.map((d, i) => [String(d), i]));
  const f = ((v: Value) => range[(index.get(String(v)) ?? 0) % range.length]) as Scale;
  f.type = 'ordinal';
  f.domain = () => domain.slice();
  f.range = () => range.slice();
  f.bandwidth = () => 0;
  f.ticks = () => domain.slice();
  f.format = (v) => String(v);
  f.invert = (c) => domain[range.indexOf(String(c))] ?? domain[0];
  return f;
}

// ---- SVG builder ------------------------------------------------------------

export interface SvgNode {
  tag: string;
  attrs: Record<string, Value>;
  children: SvgNode[];
  text?: string;
  append(child: SvgNode): SvgNode;
  append(tag: string, attrs?: Record<string, Value>, text?: string): SvgNode;
  group(className: string, transform?: string): SvgNode;
  count(): number;
  toString(): string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const fmtAttr = (v: Value) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : esc(v));

function node(tag: string, attrs: Record<string, Value> = {}, text?: string): SvgNode {
  const n: SvgNode = {
    tag, attrs, children: [], text,
    append(a: SvgNode | string, at?: Record<string, Value>, t?: string) {
      const child = typeof a === 'string' ? node(a, at, t) : a;
      n.children.push(child);
      return child;
    },
    group(className, transform) {
      return n.append('g', transform ? { class: className, transform } : { class: className });
    },
    count() {
      return n.children.reduce((s, c) => s + 1 + c.count(), 0);
    },
    toString() {
      const a = Object.entries(n.attrs).map(([k, v]) => ` ${k}="${fmtAttr(v)}"`).join('');
      const inner = (n.text !== undefined ? esc(n.text) : '') + n.children.map((c) => c.toString()).join('');
      return `<${n.tag}${a}>${inner}</${n.tag}>`;
    },
  };
  return n;
}

export function createSvg(width: number, height: number): SvgNode {
  return node('svg', { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `0 0 ${width} ${height}`, 'font-family': 'sans-serif', 'font-size': 10 });
}

function tickPos(scale: Scale, v: Value): number {
  return Number(scale(v)) + scale.bandwidth() / 2;
}

/** Horizontal axis drawn at pixel row `y`. */
export function axisBottom(scale: Scale, y: number): SvgNode {
  const g = node('g', { class: 'axis x-axis', transform: `translate(0,${y})` });
  const [r0, r1] = scale.range().map(Number);
  g.append('path', { class: 'domain', d: `M${r0},0H${r1}`, stroke: '#000' });
  for (const t of scale.ticks(6)) {
    const tick = g.append('g', { class: 'tick', transform: `translate(${tickPos(scale, t)},0)` });
    tick.append('line', { y2: 6, stroke: '#000' });
    tick.append('text', { y: 18, 'text-anchor': 'middle' }, scale.format(t));
  }
  return g;
}

/** Vertical axis drawn at pixel column `x`. */
export function axisLeft(scale: Scale, x: number): SvgNode {
  const g = node('g', { class: 'axis y-axis', transform: `translate(${x},0)` });
  const [r0, r1] = scale.range().map(Number);
  g.append('path', { class: 'domain', d: `M0,${r0}V${r1}`, stroke: '#000' });
  for (const t of scale.ticks(5)) {
    const tick = g.append('g', { class: 'tick', transform: `translate(0,${tickPos(scale, t)})` });
    tick.append('line', { x2: -6, stroke: '#000' });
    tick.append('text', { x: -9, dy: '0.32em', 'text-anchor': 'end' }, scale.format(t));
  }
  return g;
}

export const LIB = { createSvg, axisBottom, axisLeft, scaleLinear, scaleSqrt, scaleLog, scaleTime, scaleBand, scalePoint, scaleOrdinal };
export const LIB_NAMES = Object.keys(LIB) as (keyof typeof LIB)[];
