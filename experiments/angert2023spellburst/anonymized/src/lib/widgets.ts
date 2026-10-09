// P5 [tool_1 modify]: instantiate the parameterised template (r14) with widget values (r17).
import type { Code, WidgetSpec, WidgetValues } from './types';
import { parseSpec, pretty } from './spec';

const WHOLE = /^\{\{\s*([A-Za-z0-9_]+)\s*\}\}$/;
const INNER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export function defaultValues(widgets: WidgetSpec[]): WidgetValues {
  return Object.fromEntries(widgets.map((w) => [w.name, w.default]));
}

export function placeholdersIn(template: Code): string[] {
  return [...new Set([...template.matchAll(INNER)].map((m) => m[1]))];
}

export function instantiate(template: Code, values: WidgetValues): Code {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const whole = v.match(WHOLE);
      if (whole && whole[1] in values) return values[whole[1]];
      return v.replace(INNER, (m, name) => (name in values ? String(values[name]) : m));
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return pretty(walk(parseSpec(template)));
}

/** Validation of model output r12: keeps only well-formed widgets. */
export function sanitizeWidgets(raw: unknown): WidgetSpec[] {
  const list = Array.isArray(raw) ? raw : (raw as { widgets?: unknown })?.widgets;
  if (!Array.isArray(list)) throw new Error('Widget spec must be a list');
  const kinds = ['slider', 'select', 'color', 'checkbox', 'text'];
  const out: WidgetSpec[] = [];
  for (const w of list as Record<string, unknown>[]) {
    if (!w || typeof w.name !== 'string' || !/^[A-Za-z0-9_]+$/.test(w.name)) continue;
    if (!kinds.includes(w.kind as string)) continue;
    const spec: WidgetSpec = {
      name: w.name,
      label: typeof w.label === 'string' ? w.label : w.name,
      kind: w.kind as WidgetSpec['kind'],
      default: (w.default ?? '') as WidgetSpec['default'],
      description: typeof w.description === 'string' ? w.description : undefined,
    };
    if (spec.kind === 'slider') {
      spec.min = Number(w.min ?? 0);
      spec.max = Number(w.max ?? 100);
      spec.step = Number(w.step ?? (spec.max - spec.min) / 100);
      spec.default = Number(spec.default);
      if (!Number.isFinite(spec.default as number)) spec.default = spec.min;
    }
    if (spec.kind === 'select') {
      if (!Array.isArray(w.options) || w.options.length === 0) continue;
      spec.options = w.options as (string | number)[];
      if (!spec.options.includes(spec.default as string)) spec.default = spec.options[0];
    }
    if (spec.kind === 'checkbox') spec.default = Boolean(spec.default);
    out.push(spec);
  }
  if (out.length === 0) throw new Error('No valid widgets in model output');
  return out;
}
