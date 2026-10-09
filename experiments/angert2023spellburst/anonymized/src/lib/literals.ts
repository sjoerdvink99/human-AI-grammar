// P6 [tool_1 extract] code → literal record (r18); P7 [tool_1 modify] apply overrides (r20).
import type { Code, Literal, LiteralOverrides } from './types';
import { parseSpec, pretty } from './spec';

const ENUMS: Record<string, string[]> = {
  mark: ['bar', 'line', 'point', 'area', 'tick', 'rect', 'circle', 'square', 'text', 'rule', 'arc', 'boxplot', 'trail'],
  type: ['quantitative', 'nominal', 'ordinal', 'temporal'],
  aggregate: ['count', 'sum', 'mean', 'median', 'min', 'max', 'distinct', 'stdev'],
  interpolate: ['linear', 'monotone', 'step', 'basis', 'cardinal'],
  orient: ['vertical', 'horizontal'],
  scheme: ['category10', 'tableau10', 'set2', 'dark2', 'viridis', 'blues', 'greens', 'reds', 'oranges', 'purples', 'plasma', 'magma'],
  timeUnit: ['year', 'quarter', 'month', 'yearmonth', 'date', 'day', 'hours'],
  sort: ['ascending', 'descending', '-x', '-y', 'x', 'y'],
  stack: ['zero', 'normalize', 'center'],
};
const COLOR_KEYS = new Set(['color', 'fill', 'stroke', 'background']);
const SKIP_KEYS = new Set(['$schema', 'data', 'datasets', 'field', 'url', 'as', 'calculate', 'filter', 'expr', 'groupby']);
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function enumKey(path: (string | number)[]): string | undefined {
  const key = String(path[path.length - 1]);
  if (key === 'type' && path[path.length - 2] === 'mark') return 'mark';
  if (key === 'type' && path.includes('encoding')) return 'type';
  if (key === 'mark') return 'mark';
  return key in ENUMS && key !== 'type' ? key : undefined;
}

export function extractLiterals(code: Code): Literal[] {
  const out: Literal[] = [];
  const walk = (v: unknown, path: (string | number)[]) => {
    const key = path[path.length - 1];
    if (typeof key === 'string' && SKIP_KEYS.has(key)) return;
    const pretty = path.join('.');
    if (typeof v === 'number') out.push({ path, key: pretty, value: v, type: 'number' });
    else if (typeof v === 'boolean') out.push({ path, key: pretty, value: v, type: 'boolean' });
    else if (typeof v === 'string') {
      const ek = enumKey(path);
      if (HEX.test(v) || (typeof key === 'string' && COLOR_KEYS.has(key))) {
        out.push({ path, key: pretty, value: v, type: 'color' });
      } else if (ek) {
        const options = ENUMS[ek].includes(v) ? ENUMS[ek] : [v, ...ENUMS[ek]];
        out.push({ path, key: pretty, value: v, type: 'enum', options });
      } else out.push({ path, key: pretty, value: v, type: 'string' });
    } else if (Array.isArray(v)) {
      // arrays of plain values (e.g. domains) are tweakable element-wise only when short
      if (v.length <= 6) v.forEach((x, i) => walk(x, [...path, i]));
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
    }
  };
  walk(parseSpec(code), []);
  return out;
}

export function applyLiterals(code: Code, overrides: LiteralOverrides): Code {
  if (!overrides || Object.keys(overrides).length === 0) return code;
  const spec = parseSpec(code);
  const byKey = new Map(extractLiterals(code).map((l) => [l.key, l]));
  for (const [key, value] of Object.entries(overrides)) {
    const lit = byKey.get(key);
    if (!lit) continue;
    let target: Record<string | number, unknown> = spec;
    for (const p of lit.path.slice(0, -1)) target = target[p] as Record<string | number, unknown>;
    target[lit.path[lit.path.length - 1]] = value;
  }
  return pretty(spec);
}

/** Color inputs only accept #rrggbb — convert named / short colors where possible. */
export function toHexColor(value: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  if (/^#[0-9a-f]{3}$/i.test(value)) return '#' + [...value.slice(1)].map((c) => c + c).join('');
  if (typeof document !== 'undefined') {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) {
      ctx.fillStyle = value;
      if (/^#[0-9a-f]{6}$/i.test(ctx.fillStyle)) return ctx.fillStyle;
    }
  }
  return '#000000';
}
