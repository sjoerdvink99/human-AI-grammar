// Process 7, [tool_2 match]: edit_rule + working_design + target_device -> quick_edit_rules.
// A predefined collection of responsive design patterns: "when the author does X on device Y, also consider Z".
import type { Dataset, Design, Device, Rule } from '../types';
import { applyRule } from '../grammar/compile';
import { isSmall } from '../data/devices';
import { categoryCount } from '../render/dataUtils';

export interface QuickEdit {
  id: string;
  pattern: string;
  label: string;
  rule: Rule;
}

interface Pattern {
  name: string;
  when: (edit: Rule, d: Design, device: Device, data: Dataset) => boolean;
  suggest: (edit: Rule, d: Design, device: Device, data: Dataset) => { label: string; rule: Rule }[];
}

const annId = (r: Rule) => (r.specifier.includes('#') ? r.specifier.split('.')[0].split('#')[1] : null);

export const PATTERNS: Pattern[] = [
  {
    name: 'reposition-annotation→drop-connector',
    when: (e) => e.specifier.startsWith('annotation') && e.action === 'reposition' && e.option?.to !== 'caption',
    suggest: (e) => {
      const id = annId(e);
      const spec = id ? `annotation#${id}.connector` : 'annotation.*.connector';
      return [{ label: 'Remove the connector line of the moved annotation', rule: { specifier: spec, action: 'remove' } }];
    },
  },
  {
    name: 'reposition-annotation-small→shrink-text',
    when: (e, _d, dev) => e.specifier.startsWith('annotation') && e.action === 'reposition' && isSmall(dev),
    suggest: (e) => {
      const id = annId(e);
      return [
        {
          label: 'Use smaller annotation text on this small screen',
          rule: { specifier: id ? `annotation#${id}` : 'annotation.*', action: 'modify', option: { fontSize: 10 } },
        },
      ];
    },
  },
  {
    name: 'transpose→legend-top',
    when: (e, d) => e.action === 'transpose' && !!d.color && d.legend.visible && d.legend.orient === 'right',
    suggest: () => [{ label: 'Move the legend to the top to give bars more width', rule: { specifier: 'legend', action: 'modify', option: { orient: 'top' } } }],
  },
  {
    name: 'transpose→reset-label-angle',
    when: (e, d) => e.action === 'transpose' && d.axisX.labelAngle !== 0,
    suggest: () => [{ label: 'Reset category label rotation (labels are now horizontal)', rule: { specifier: 'axis.x.labels', action: 'modify', option: { angle: 0 } } }],
  },
  {
    name: 'remove-legend→direct-labels',
    when: (e, d) => e.specifier === 'legend' && e.action === 'remove' && !!d.color,
    suggest: () => [{ label: 'Label series directly so colors stay identifiable', rule: { specifier: 'mark.label', action: 'add' } }],
  },
  {
    name: 'hide-measure-axis→value-labels',
    when: (e) => e.specifier === 'axis.y' && e.action === 'remove',
    suggest: () => [{ label: 'Show values on the marks instead of an axis', rule: { specifier: 'mark.label', action: 'add' } }],
  },
  {
    name: 'filter→title-note',
    when: (e, d) => e.specifier === 'data' && e.action === 'filter' && !!e.option?.topN && !d.subtitle.includes('Top'),
    suggest: (e) => [{ label: `Add a "Top ${e.option!.topN}" note to the subtitle`, rule: { specifier: 'subtitle', action: 'modify', option: { text: `Top ${e.option!.topN} shown` } } }],
  },
  {
    name: 'remove-annotation→tooltip',
    when: (e, d) => e.specifier.startsWith('annotation') && e.action === 'remove' && !d.tooltip,
    suggest: () => [{ label: 'Add tooltips so annotated details remain reachable', rule: { specifier: 'tooltip', action: 'add' } }],
  },
  {
    name: 'smaller-labels-small→tooltip',
    when: (e, d, dev) => e.specifier.startsWith('axis') && Number(e.option?.fontSize) < 10 && isSmall(dev) && !d.tooltip,
    suggest: () => [{ label: 'Add tooltips to compensate for small text', rule: { specifier: 'tooltip', action: 'add' } }],
  },
  {
    name: 'bigger-marks-crowded→rotate-labels',
    when: (e, d, dev, data) =>
      ((e.specifier === 'mark' && (Number(e.option?.size) > 0 || e.option?.type === 'bar')) || (e.specifier.startsWith('axis.x.labels') && e.option?.angle === 0)) &&
      !d.transposed &&
      d.axisX.labelAngle === 0 &&
      categoryCount(d, data) * 40 > dev.width,
    suggest: () => [{ label: 'Rotate category labels to avoid overlap', rule: { specifier: 'axis.x.labels', action: 'modify', option: { angle: -90 } } }],
  },
  {
    name: 'line-chart-small→drop-points',
    when: (e, d, dev) => e.specifier === 'mark' && e.option?.type === 'line' && d.mark.points && isSmall(dev),
    suggest: () => [{ label: 'Hide point markers on the line for a small screen', rule: { specifier: 'mark', action: 'modify', option: { points: false } } }],
  },
  {
    name: 'point-chart→tooltip',
    when: (e, d) => e.specifier === 'mark' && e.option?.type === 'point' && !d.tooltip,
    suggest: () => [{ label: 'Add tooltips to identify points', rule: { specifier: 'tooltip', action: 'add' } }],
  },
  {
    name: 'resize-smaller→fewer-ticks',
    when: (e, d, dev) => e.specifier === 'view' && Number(e.option?.width ?? dev.width) < 420 && (d.axisY.tickCount ?? 99) > 3,
    suggest: () => [{ label: 'Use fewer ticks on the value axis', rule: { specifier: 'axis.y', action: 'modify', option: { tickCount: 3 } } }],
  },
  {
    name: 'bigger-title-small→left-align',
    when: (e, d, dev) => e.specifier === 'title' && Number(e.option?.fontSize) > 16 && isSmall(dev) && d.title.anchor !== 'start',
    suggest: () => [{ label: 'Left-align the title to save width', rule: { specifier: 'title', action: 'modify', option: { anchor: 'start' } } }],
  },
  {
    name: 'legend-moved-small→legend-bottom',
    when: (e, d, dev) => e.specifier === 'legend' && e.option?.orient === 'left' && isSmall(dev),
    suggest: () => [{ label: 'Place the legend at the bottom instead of the side', rule: { specifier: 'legend', action: 'modify', option: { orient: 'bottom' } } }],
  },
];

export function matchQuickEdits(edit: Rule, design: Design, device: Device, data: Dataset): QuickEdit[] {
  const out: QuickEdit[] = [];
  for (const p of PATTERNS) {
    if (!p.when(edit, design, device, data)) continue;
    for (const s of p.suggest(edit, design, device, data)) {
      // only keep quick edits that actually change the design
      let changed = false;
      try {
        changed = JSON.stringify(applyRule(design, s.rule)) !== JSON.stringify(design);
      } catch {
        changed = false;
      }
      if (changed) out.push({ id: `q${out.length}-${Date.now().toString(36)}`, pattern: p.name, ...s });
    }
  }
  return out;
}
