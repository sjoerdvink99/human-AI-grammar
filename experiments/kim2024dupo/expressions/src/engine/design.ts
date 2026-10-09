// tool_1: builds and composes design records.
import type { ChartSettings, Data, Design, Rule, TargetDevice } from '../types';
import { applyRules } from './rules';

export const DESKTOP: TargetDevice = { name: 'Desktop', width: 960, height: 600 };

export const DEVICES: TargetDevice[] = [
  { name: 'Phone (portrait)', width: 390, height: 844 },
  { name: 'Phone (landscape)', width: 844, height: 390 },
  { name: 'Tablet (portrait)', width: 768, height: 1024 },
  { name: 'Small widget', width: 320, height: 320 },
];

let counter = 0;
export const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/** P1 · [tool_1 execute]: data + chart_settings → source_design. */
export function buildSourceDesign(data: Data, settings: ChartSettings): Design {
  const field = (n: string) => data.fields.find((f) => f.name === n);
  const xf = field(settings.x)!;
  const yf = field(settings.y)!;
  const agg = settings.aggregate === 'none' ? undefined : settings.aggregate;
  const x: Record<string, unknown> = { field: xf.name, type: xf.type, axis: { labelAngle: 0 } };
  const y: Record<string, unknown> = { field: yf.name, type: yf.type, axis: {} };
  if (agg === 'count') {
    delete y.field;
    y.aggregate = 'count';
    y.type = 'quantitative';
  } else if (agg) y.aggregate = agg;
  if (xf.type === 'temporal' && agg) x.timeUnit = 'yearmonth';
  if (settings.mark === 'bar' && xf.type === 'nominal') x.sort = '-y';
  const encoding: Record<string, unknown> = { x, y };
  if (settings.color) {
    const cf = field(settings.color)!;
    encoding.color = { field: cf.name, type: cf.type === 'quantitative' ? 'quantitative' : 'nominal', legend: { orient: 'right' } };
  }
  const spec = {
    title: { text: settings.title, anchor: 'start', fontSize: 16 },
    width: settings.width,
    height: settings.height,
    autosize: { type: 'fit', contains: 'padding' },
    data: { name: 'table' },
    mark: { type: settings.mark, tooltip: true, ...(settings.mark === 'line' ? { strokeWidth: 2.5, point: false } : {}) },
    encoding,
    config: { axis: { labelFontSize: 11, titleFontSize: 12 }, legend: { labelFontSize: 11, titleFontSize: 12 } },
  };
  return {
    id: 'source', label: 'Source design (desktop)', device: { ...DESKTOP, width: settings.width + 60, height: settings.height + 120 },
    settings, data, rules: [], atoms: [], spec, version: 1,
  };
}

/** Plot size that fits a device frame (padding for title, axes, legend). */
export function plotSizeFor(device: TargetDevice, src: Design) {
  const width = Math.max(120, device.width - 30); // total chart width (autosize fit)
  // naive proportional rescale, keeping the desktop aspect ratio
  const ratio = (src.spec.height as number) / (src.spec.width as number);
  const height = Math.max(80, Math.round(width * ratio));
  return { width, height };
}

/** P2 · [tool_1 compose]: source_design + target_device + constraints → working_design. */
export function composeWorkingDesign(source: Design, device: TargetDevice): Design {
  const spec = clone(source.spec);
  const size = plotSizeFor(device, source);
  spec.width = size.width;
  spec.height = size.height;
  return { ...source, id: 'working', label: `Working design (${device.name})`, device, spec, rules: [], atoms: [], version: 1, parentId: source.id };
}

/** P4 · [tool_1 modify]: working_design_n + accepted_suggestion → working_design_n+1. */
export function acceptSuggestion(working: Design, suggestion: Design): Design {
  const next = applyRules(working, suggestion.rules);
  return { ...next, id: working.id, label: working.label, atoms: [...new Set([...working.atoms, ...suggestion.atoms])], version: working.version + 1 };
}

/** P5 · [tool_1 compose]: working_design + chosen_alteration → branched_design. */
export function composeBranch(working: Design, alteration: Design, index: number): Design {
  const base: Design = { ...working, rules: [], atoms: [] };
  const next = applyRules(base, alteration.rules);
  return {
    ...next, id: newId('branch'), label: `Branch ${index} (${working.device.name})`,
    atoms: alteration.atoms, version: 1, parentId: working.id,
  };
}

export function withRules(d: Design, rules: Rule[]): Design {
  return applyRules(d, rules);
}
