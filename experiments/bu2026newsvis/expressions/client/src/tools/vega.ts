import * as vega from 'vega';
import { compile } from 'vega-lite';
import type { Table, SpecCheck, ChartSettings } from '../../../shared/types.ts';

type Spec = Record<string, any>;

/** Injects chart_data into the spec and applies chart_settings overrides. */
export function buildSpec(spec: Spec, data: Table, settings?: ChartSettings): Spec {
  const s: Spec = JSON.parse(JSON.stringify(spec));
  s.$schema = 'https://vega.github.io/schema/vega-lite/v5.json';
  s.data = { values: data.rows };
  delete s.datasets;
  if (Array.isArray(s.layer)) for (const l of s.layer) if (l.data && (l.data.name || l.data.url)) delete l.data;
  if (settings) {
    if (settings.title) s.title = settings.title;
    if (settings.width) s.width = settings.width;
    if (settings.height) s.height = settings.height;
    const units: Spec[] = Array.isArray(s.layer) ? s.layer : [s];
    for (const u of units) {
      if (settings.markType && u.mark && units.length === 1) u.mark = typeof u.mark === 'string' ? settings.markType : { ...u.mark, type: settings.markType };
      if (settings.color && u.mark) {
        u.mark = typeof u.mark === 'string' ? { type: u.mark } : u.mark;
        u.mark.color = settings.color;
        if (u.encoding?.color && !u.encoding.color.field) delete u.encoding.color;
      }
    }
  }
  return s;
}

function collectFields(node: unknown, out: Set<string>) {
  if (Array.isArray(node)) node.forEach((n) => collectFields(n, out));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'data') continue;
      if (k === 'field' && typeof v === 'string') out.add(v.split('.')[0]);
      else collectFields(v, out);
    }
  }
}

/** tool_3 evaluate: vega_spec -> spec_check (valid | invalid) */
export function checkSpec(spec: Spec, data: Table): SpecCheck {
  const messages: string[] = [];
  if (!spec || typeof spec !== 'object') return { verdict: 'invalid', messages: ['Spec is not an object'] };
  for (const k of ['concat', 'hconcat', 'vconcat', 'facet', 'repeat']) if (k in spec) messages.push(`Composite view "${k}" is not supported`);
  if (!spec.mark && !spec.layer) messages.push('Spec has no mark or layer');
  const fields = new Set<string>();
  collectFields({ ...spec, transform: undefined }, fields);
  const calc = new Set<string>();
  collectAs(spec.transform, calc);
  if (Array.isArray(spec.layer)) spec.layer.forEach((l: Spec) => collectAs(l.transform, calc));
  for (const f of fields) if (!data.columns.includes(f) && !calc.has(f)) messages.push(`Field "${f}" is not in chart_data (${data.columns.join(', ')})`);
  if (!messages.length) {
    try {
      const warnings: string[] = [];
      compile(buildSpec(spec, data) as any, { logger: { warn: (...a: unknown[]) => { warnings.push(a.join(' ')); return undefined as any; }, info: () => undefined as any, debug: () => undefined as any, level: () => 0 } as any });
      if (warnings.length) messages.push(...warnings.map((w) => `warning: ${w}`));
    } catch (e) {
      messages.push(`Vega-Lite compile error: ${(e as Error).message}`);
    }
  }
  return { verdict: messages.some((m) => !m.startsWith('warning')) ? 'invalid' : 'valid', messages };
}
function collectAs(transforms: unknown, out: Set<string>) {
  if (!Array.isArray(transforms)) return;
  for (const t of transforms) {
    const as = (t as Spec).as;
    if (typeof as === 'string') out.add(as);
    else if (Array.isArray(as)) as.forEach((a) => typeof a === 'string' && out.add(a));
    for (const v of Object.values(t as Spec)) if (Array.isArray(v)) v.forEach((x) => x && typeof x === 'object' && typeof x.as === 'string' && out.add(x.as));
  }
}

/** tool_3 execute: vega_spec + chart_data -> chart (a live Vega view rendered as SVG) */
export async function renderChart(container: HTMLElement, spec: Spec, data: Table, settings?: ChartSettings): Promise<vega.View> {
  const vl = compile(buildSpec(spec, data, settings) as any).spec;
  const view = new vega.View(vega.parse(vl), { renderer: 'svg', container, hover: false });
  await view.runAsync();
  return view;
}

/** Distinct values per field (for model prompts). */
export function fieldValues(data: Table, max = 40): Record<string, (string | number)[]> {
  return Object.fromEntries(data.columns.map((c) => {
    const vals = [...new Set(data.rows.map((r) => r[c]).filter((v) => v !== null))] as (string | number)[];
    if (vals.length <= max) return [c, vals];
    const step = Math.ceil(vals.length / max);
    return [c, vals.filter((_, i) => i % step === 0)];
  }));
}
