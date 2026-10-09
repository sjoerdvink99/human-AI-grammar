// Process 6 (edit propagation) and process 7 (quick edits).
import type { Design, EditRequest, PropagationControls, Rule, TargetDevice } from '../types';
import { applyRules, categoryAxis, formatRule, titleText } from './rules';

export interface PropertyDef {
  key: string;
  label: string;
  kind: 'text' | 'number' | 'color' | 'select';
  options?: string[];
}

/** Editable properties per edit target (fields of the edit_request form). */
export const EDIT_PROPERTIES: Record<EditRequest['target'], PropertyDef[]> = {
  title: [
    { key: 'text', label: 'Text', kind: 'text' },
    { key: 'fontSize', label: 'Font size', kind: 'number' },
    { key: 'color', label: 'Color', kind: 'color' },
  ],
  xAxis: [
    { key: 'axisTitle', label: 'Axis title', kind: 'text' },
    { key: 'labelFontSize', label: 'Label font size', kind: 'number' },
    { key: 'labelAngle', label: 'Label angle', kind: 'number' },
  ],
  yAxis: [
    { key: 'axisTitle', label: 'Axis title', kind: 'text' },
    { key: 'labelFontSize', label: 'Label font size', kind: 'number' },
    { key: 'format', label: 'Number format', kind: 'select', options: ['', '~s', '.1f', ',.0f', '%'] },
  ],
  mark: [
    { key: 'color', label: 'Color (no color field)', kind: 'color' },
    { key: 'scheme', label: 'Color scheme', kind: 'select', options: ['tableau10', 'set2', 'dark2', 'category10', 'pastel1'] },
    { key: 'opacity', label: 'Opacity', kind: 'number' },
    { key: 'strokeWidth', label: 'Line width', kind: 'number' },
    { key: 'size', label: 'Point / bar size', kind: 'number' },
  ],
  legend: [
    { key: 'title', label: 'Legend title', kind: 'text' },
    { key: 'orient', label: 'Position', kind: 'select', options: ['right', 'left', 'top', 'bottom'] },
  ],
};

const SIZE_KEYS = new Set(['fontSize', 'labelFontSize', 'strokeWidth', 'size']);

/** P6 · [tool_1 translate]: edit_request → edit_rule. */
export function editRequestToRule(req: EditRequest): Rule {
  const def = EDIT_PROPERTIES[req.target].find((p) => p.key === req.property);
  if (!def) throw new Error(`Unknown property ${req.property}`);
  let value: string | number = req.value;
  if (def.kind === 'number') {
    value = Number(req.value);
    if (!Number.isFinite(value)) throw new Error(`"${req.value}" is not a number`);
  }
  if (req.target === 'legend' && req.property === 'orient') {
    return { target: 'legend', action: 'reposition', options: { orient: value } };
  }
  return { target: req.target, action: 'modify', options: { [req.property]: value } };
}

/** Scale size-like numeric options of a rule from one device width to another. */
export function scaleRule(rule: Rule, from: TargetDevice, to: TargetDevice): Rule {
  if (!rule.options) return rule;
  const f = Math.sqrt(to.width / from.width);
  const options = Object.fromEntries(
    Object.entries(rule.options).map(([k, v]) => [k, SIZE_KEYS.has(k) && typeof v === 'number' ? Math.round(v * f * 10) / 10 : v]),
  );
  return { ...rule, options };
}

/** P6 · [tool_4 execute]: edit_rule + propagation_controls → updated artboards. */
export function propagateEdit(rule: Rule, reference: Design, artboards: Design[], controls: PropagationControls): Design[] {
  return artboards.map((d) => {
    if (!controls.artboards[d.id]) return d;
    const r = controls.mode === 'scaled' ? scaleRule(rule, reference.device, d.device) : rule;
    return { ...applyRules(d, [r]), version: d.version + 1 };
  });
}

export interface QuickEdit {
  rule: Rule;
  reason: string;
}

/** P7 · [tool_2 match]: working_design + edit_rule + target_device → quick_edit_rules. */
export function matchQuickEdits(working: Design, editRule: Rule, device: TargetDevice): QuickEdit[] {
  const spec = working.spec as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const narrow = device.width < 500;
  const o = editRule.options ?? {};
  const out: QuickEdit[] = [];
  const reference = { name: 'Desktop', width: 960, height: 600 };

  const numericSize = Object.keys(o).find((k) => SIZE_KEYS.has(k));
  if (numericSize) {
    const scaled = scaleRule(editRule, reference, device);
    out.push({ rule: scaled, reason: `Scale ${numericSize} to the ${device.width}px width of ${device.name}` });
  }
  if (editRule.target === 'title' && ('text' in o || 'fontSize' in o)) {
    const fs = Number(o.fontSize ?? spec.title?.fontSize ?? 16);
    const len = String(o.text ?? titleText(spec)).length;
    if (len * fs * 0.55 > (spec.width as number)) out.push({ rule: { target: 'title', action: 'wrap', options: { maxChars: 'fit' } }, reason: 'The title is wider than the chart on this device: wrap it' });
    if (narrow && fs > 15) out.push({ rule: { target: 'title', action: 'modify', options: { fontSize: 14 } }, reason: 'Large titles take much of a narrow screen' });
  }
  if ((editRule.target === 'xAxis' || editRule.target === 'yAxis') && 'labelFontSize' in o) {
    const other = editRule.target === 'xAxis' ? 'yAxis' : 'xAxis';
    out.push({ rule: { target: other, action: 'modify', options: { labelFontSize: o.labelFontSize } }, reason: 'Keep both axes consistent' });
    if (narrow && categoryAxis(spec) === 'x' && spec.encoding.x.type === 'nominal' && editRule.target === 'xAxis') {
      out.push({ rule: { target: 'xAxis', action: 'modify', options: { labelAngle: -90 } }, reason: 'Larger category labels need rotation on a narrow screen' });
    }
  }
  if ((editRule.target === 'xAxis' || editRule.target === 'yAxis') && 'axisTitle' in o && narrow) {
    out.push({ rule: { target: editRule.target, action: 'remove', options: { part: 'title' } }, reason: 'Axis titles cost space on narrow screens' });
  }
  if (editRule.target === 'legend' && narrow && (o.orient === 'right' || o.orient === 'left' || 'title' in o)) {
    out.push({ rule: { target: 'legend', action: 'reposition', options: { orient: 'top' } }, reason: 'Side legends shrink the plot on narrow screens' });
    out.push({ rule: { target: 'legend', action: 'modify', options: { title: null as unknown as string } }, reason: 'Drop the legend title to save space' });
  }
  if (editRule.target === 'mark') {
    const mark = typeof spec.mark === 'string' ? spec.mark : spec.mark.type;
    if (narrow && mark === 'line') out.push({ rule: { target: 'mark', action: 'modify', options: { strokeWidth: 1.5 } }, reason: 'Thinner lines separate series on small screens' });
    if (narrow && mark === 'point') out.push({ rule: { target: 'mark', action: 'modify', options: { size: 20 } }, reason: 'Smaller points reduce overplotting' });
    if ('opacity' in o && Number(o.opacity) < 0.5) out.push({ rule: { target: 'mark', action: 'modify', options: { opacity: 0.7 } }, reason: 'Very transparent marks are hard to see on mobile' });
  }
  if (narrow && !out.some((q) => q.rule.target === 'text')) {
    out.push({ rule: { target: 'text', action: 'resize', options: { scale: 0.85 } }, reason: `Slightly smaller text suits ${device.name}` });
  }
  const seen = new Set([formatRule(editRule)]);
  return out.filter((q) => (seen.has(formatRule(q.rule)) ? false : (seen.add(formatRule(q.rule)), true)));
}
