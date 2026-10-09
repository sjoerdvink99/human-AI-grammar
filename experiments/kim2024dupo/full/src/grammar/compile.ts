// tool_4 = responsive visualization transformation grammar and compiler.
// [tool_4 execute]: applies transformation rules to a design specification.
//
// A rule is { specifier, action, option }.
//   specifier  what the rule targets:
//     view | data | axes | mark | mark.label | legend | title | subtitle | tooltip
//     axis.x | axis.y | axis.*   (+ .labels | .grid | .title)       axis.x = axis of the x field (category/time)
//     annotation.* | annotation#<id>   (+ .connector)
//   action     modify | add | remove | transpose | reposition | filter
//   option     action parameters
import type { AxisSpec, Design, Rule } from '../types';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export class RuleError extends Error {}

function applyAxis(axis: AxisSpec, sub: string | undefined, rule: Rule) {
  const o = rule.option ?? {};
  if (!sub) {
    if (rule.action === 'remove') axis.visible = false;
    else if (rule.action === 'add') axis.visible = true;
    else if (rule.action === 'modify') {
      if ('tickCount' in o) axis.tickCount = o.tickCount as number | null;
      if ('visible' in o) axis.visible = !!o.visible;
    } else throw new RuleError(`unsupported action ${rule.action} on axis`);
    return;
  }
  if (sub === 'labels') {
    if (rule.action !== 'modify') throw new RuleError('axis labels only support modify');
    if ('angle' in o) axis.labelAngle = Number(o.angle);
    if ('limit' in o) axis.labelLimit = Number(o.limit);
    if ('fontSize' in o) axis.labelFontSize = Number(o.fontSize);
  } else if (sub === 'grid') {
    axis.grid = rule.action !== 'remove';
  } else if (sub === 'title') {
    axis.titleVisible = rule.action !== 'remove';
  } else throw new RuleError(`unknown axis part ${sub}`);
}

export function applyRule(input: Design, rule: Rule): Design {
  const d = clone(input);
  const o = rule.option ?? {};
  const [head, ...rest] = rule.specifier.split('.');

  if (head.startsWith('annotation')) {
    const id = head.includes('#') ? head.split('#')[1] : '*';
    const sub = rest[0] === '*' ? rest[1] : rest[0];
    const targets = d.annotations.filter((a) => id === '*' || a.id === id);
    for (const a of targets) {
      if (sub === 'connector') {
        a.connector = rule.action !== 'remove';
        continue;
      }
      switch (rule.action) {
        case 'remove':
          a.visible = false;
          break;
        case 'add':
          a.visible = true;
          break;
        case 'modify':
          if ('text' in o) a.text = String(o.text);
          if ('fontSize' in o) a.fontSize = Number(o.fontSize);
          break;
        case 'reposition':
          if (o.to === 'caption') {
            a.visible = false;
          } else {
            if ('dx' in o) a.dx = Number(o.dx);
            if ('dy' in o) a.dy = Number(o.dy);
          }
          break;
        default:
          throw new RuleError(`unsupported action ${rule.action} on annotation`);
      }
    }
    if (rule.action === 'reposition' && o.to === 'caption') {
      d.subtitle = targets.map((a) => a.text).join(' · ');
    }
    return d;
  }

  if (head === 'axis') {
    const which = rest[0];
    const sub = rest[1];
    const axes = which === 'x' ? [d.axisX] : which === 'y' ? [d.axisY] : [d.axisX, d.axisY];
    for (const a of axes) applyAxis(a, sub, rule);
    return d;
  }

  switch (rule.specifier) {
    case 'view':
      if ('width' in o) d.width = Number(o.width);
      if ('height' in o) d.height = Number(o.height);
      return d;
    case 'data':
      if (rule.action === 'filter') d.dataFilter.topN = (o.topN as number | null) ?? null;
      else if (rule.action === 'modify' && 'aggregate' in o) d.aggregate = o.aggregate as Design['aggregate'];
      return d;
    case 'axes':
      if (rule.action !== 'transpose') throw new RuleError('axes only support transpose');
      d.transposed = !d.transposed;
      return d;
    case 'mark':
      if (rule.action !== 'modify') throw new RuleError('mark only supports modify');
      if ('type' in o) d.chartType = o.type as Design['chartType'];
      if ('size' in o) d.mark.size = o.size as number | null;
      if ('strokeWidth' in o) d.mark.strokeWidth = Number(o.strokeWidth);
      if ('points' in o) d.mark.points = !!o.points;
      if ('opacity' in o) d.mark.opacity = Number(o.opacity);
      return d;
    case 'mark.label':
      d.directLabels = rule.action !== 'remove';
      return d;
    case 'legend':
      if (rule.action === 'remove') d.legend.visible = false;
      else if (rule.action === 'add') d.legend.visible = true;
      if ('orient' in o) d.legend.orient = o.orient as Design['legend']['orient'];
      return d;
    case 'title':
      if (rule.action === 'remove') d.title.visible = false;
      else if (rule.action === 'add') d.title.visible = true;
      if ('text' in o) d.title.text = String(o.text);
      if ('fontSize' in o) d.title.fontSize = Number(o.fontSize);
      if ('anchor' in o) d.title.anchor = o.anchor as 'start' | 'middle';
      return d;
    case 'subtitle':
      d.subtitle = rule.action === 'remove' ? '' : String(o.text ?? '');
      return d;
    case 'tooltip':
      d.tooltip = rule.action !== 'remove';
      return d;
    default:
      throw new RuleError(`unknown specifier ${rule.specifier}`);
  }
}

export function applyRules(design: Design, rules: Rule[]): Design {
  return rules.reduce(applyRule, design);
}
