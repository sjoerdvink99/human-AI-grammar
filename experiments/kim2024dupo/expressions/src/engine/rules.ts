// tool_4: transformation rules — translate atoms into rules, and execute rules on designs.
import type { Atom, Design, Rule } from '../types';
import { clone } from './design';

type Spec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** P2/P3 · [tool_4 translate]: solver atom → transformation rule. */
export function atomToRule(atom: Atom, quantAxis: 'xAxis' | 'yAxis' = 'yAxis'): Rule {
  const m = atom.match(/^(\w+)(?:\((.*)\))?$/);
  const name = m?.[1] ?? atom;
  const arg = m?.[2];
  const r = (rule: Omit<Rule, 'source'>): Rule => ({ ...rule, source: atom });
  switch (name) {
    case 'transpose':
      return r({ target: 'view', action: 'transpose', options: { categoryAxis: 'y' } });
    case 'rotate_x':
      return r({ target: 'xAxis', action: 'modify', options: { labelAngle: -Number(arg) } });
    case 'ticks_x':
      return r({ target: 'xAxis', action: 'reduce', options: { tickCount: Number(arg) } });
    case 'qtitle':
      return r({ target: quantAxis, action: 'remove', options: { part: 'title' } });
    case 'qformat':
      return r({ target: quantAxis, action: 'modify', options: { format: '~s' } });
    case 'legend':
      return arg === 'none'
        ? r({ target: 'legend', action: 'remove' })
        : r({ target: 'legend', action: 'reposition', options: { orient: arg! } });
    case 'title':
      if (arg === 'wrap') return r({ target: 'title', action: 'wrap', options: { maxChars: 'fit' } });
      if (arg === 'small') return r({ target: 'title', action: 'modify', options: { fontSize: 13 } });
      return r({ target: 'title', action: 'remove' });
    case 'aspect':
      return r({ target: 'view', action: 'resize', options: { aspect: arg! } });
    case 'topn':
      return r({ target: 'data', action: 'reduce', options: { topN: Number(arg) } });
    case 'time':
      return r({ target: 'data', action: 'aggregate', options: { timeUnit: arg! } });
    case 'mark':
      return arg === 'thin'
        ? r({ target: 'mark', action: 'modify', options: { strokeWidth: 1.5 } })
        : r({ target: 'mark', action: 'modify', options: { size: 20 } });
    case 'text':
      return r({ target: 'text', action: 'resize', options: { scale: 0.85 } });
    default:
      throw new Error(`Unknown atom ${atom}`);
  }
}

/** Category axis of a spec: 'x' unless the view is transposed. */
export function categoryAxis(spec: Spec): 'x' | 'y' {
  const enc = spec.encoding;
  return ['nominal', 'ordinal', 'temporal'].includes(enc.y?.type) && enc.x?.type === 'quantitative' ? 'y' : 'x';
}

export function atomsToRules(atoms: Atom[], base: Design): Rule[] {
  const transposed = atoms.includes('transpose') || categoryAxis(base.spec) === 'y';
  // transpose first so later axis rules see the final orientation
  const ordered = [...atoms].sort((a, b) => (a === 'transpose' ? -1 : b === 'transpose' ? 1 : 0));
  return ordered.map((a) => atomToRule(a, transposed ? 'xAxis' : 'yAxis'));
}

/** Formal text form of a rule: `target.action { key: value }`. */
export function formatRule(rule: Rule): string {
  const opts = rule.options && Object.keys(rule.options).length
    ? ' { ' + Object.entries(rule.options).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ') + ' }'
    : '';
  return `${rule.target}.${rule.action}${opts}`;
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

export function titleText(spec: Spec): string {
  const t = spec.title?.text;
  return Array.isArray(t) ? t.join(' ') : (t ?? '');
}

/** Execute one rule on a spec (mutates). Rules are idempotent "set" operations. */
function execRule(spec: Spec, rule: Rule, design: Design) {
  const o = rule.options ?? {};
  const enc = spec.encoding;
  const catKey = () => categoryAxis(spec);
  switch (`${rule.target}.${rule.action}`) {
    case 'view.transpose': {
      const want = o.categoryAxis as string;
      if (catKey() !== want) {
        const { x, y } = enc;
        enc.x = y;
        enc.y = x;
        for (const ch of [enc.x, enc.y]) {
          if (ch.sort === '-y') ch.sort = '-x';
          else if (ch.sort === '-x') ch.sort = '-y';
          if (ch.axis) delete ch.axis.labelAngle;
        }
      }
      break;
    }
    case 'xAxis.modify':
    case 'yAxis.modify': {
      const ch = rule.target === 'xAxis' ? enc.x : enc.y;
      ch.axis = ch.axis ?? {};
      for (const [k, v] of Object.entries(o)) {
        if (k === 'axisTitle') ch.axis.title = v;
        else if (v === '') delete ch.axis[k];
        else ch.axis[k] = v;
      }
      break;
    }
    case 'xAxis.reduce':
    case 'yAxis.reduce': {
      const ch = rule.target === 'xAxis' ? enc.x : enc.y;
      ch.axis = { ...(ch.axis ?? {}), tickCount: o.tickCount, labelOverlap: true };
      break;
    }
    case 'xAxis.remove':
    case 'yAxis.remove': {
      const ch = rule.target === 'xAxis' ? enc.x : enc.y;
      ch.axis = { ...(ch.axis ?? {}), title: null };
      break;
    }
    case 'legend.reposition':
      if (enc.color) {
        const horizontal = o.orient === 'top' || o.orient === 'bottom';
        enc.color.legend = { ...(enc.color.legend ?? {}), orient: o.orient, direction: horizontal ? 'horizontal' : 'vertical' };
      }
      break;
    case 'legend.remove':
      if (enc.color) enc.color.legend = null;
      break;
    case 'legend.modify':
      if (enc.color) enc.color.legend = { ...(enc.color.legend ?? {}), ...o };
      break;
    case 'title.wrap': {
      const fs = spec.title?.fontSize ?? 16;
      const max = o.maxChars === 'fit' ? Math.max(12, Math.floor(((spec.width as number) - 10) / (fs * 0.55))) : Number(o.maxChars);
      if (spec.title) spec.title.text = wrapText(titleText(spec), max);
      break;
    }
    case 'title.modify':
      spec.title = spec.title ?? { text: design.settings.title, anchor: 'start' };
      Object.assign(spec.title, o);
      if (o.text !== undefined && o.text === '') delete spec.title;
      break;
    case 'title.remove':
      delete spec.title;
      break;
    case 'view.resize': {
      const w = spec.width as number;
      const dh = design.device.height;
      if (o.aspect === 'tall') spec.height = Math.round(Math.min(dh * 0.8, w * 1.5));
      else if (o.aspect === 'square') spec.height = Math.round(Math.min(dh * 0.8, w));
      else if (o.aspect === 'fill') spec.height = Math.round(dh * 0.85);
      break;
    }
    case 'data.reduce': {
      const cat = catKey();
      const quant = cat === 'x' ? 'y' : 'x';
      const qField = enc[quant].field;
      const cField = enc[cat].field;
      spec.transform = (spec.transform ?? []).filter((t: Spec) => !t.__topN);
      spec.transform.push(
        { joinaggregate: [{ op: 'sum', field: qField, as: '__total' }], groupby: [cField], __topN: true },
        { window: [{ op: 'dense_rank', as: '__rank' }], sort: [{ field: '__total', order: 'descending' }], __topN: true },
        { filter: `datum.__rank <= ${o.topN}`, __topN: true },
      );
      break;
    }
    case 'data.aggregate': {
      const cat = catKey();
      const quant = cat === 'x' ? 'y' : 'x';
      enc[cat].timeUnit = o.timeUnit === 'year' ? 'year' : 'yearquarter';
      if (!enc[quant].aggregate) enc[quant].aggregate = 'sum';
      break;
    }
    case 'mark.modify': {
      spec.mark = typeof spec.mark === 'string' ? { type: spec.mark } : spec.mark;
      for (const [k, v] of Object.entries(o)) {
        if (k === 'scheme') {
          if (enc.color) enc.color.scale = { ...(enc.color.scale ?? {}), scheme: v };
        } else spec.mark[k] = v;
      }
      break;
    }
    case 'text.resize': {
      const s = Number(o.scale);
      spec.config = spec.config ?? {};
      spec.config.axis = { ...(spec.config.axis ?? {}), labelFontSize: Math.round(11 * s * 10) / 10, titleFontSize: Math.round(12 * s * 10) / 10 };
      spec.config.legend = { ...(spec.config.legend ?? {}), labelFontSize: Math.round(11 * s * 10) / 10, titleFontSize: Math.round(12 * s * 10) / 10 };
      if (spec.title) spec.title.fontSize = Math.round((spec.title.fontSize ?? 16) * s);
      break;
    }
    default:
      throw new Error(`Cannot execute rule ${formatRule(rule)}`);
  }
}

/** [tool_4 execute]: design + rules → new design (pure). */
export function applyRules(design: Design, rules: Rule[]): Design {
  const spec = clone(design.spec);
  for (const rule of rules) execRule(spec, rule, design);
  return { ...design, spec, rules: [...design.rules, ...rules] };
}

/** Strip internal markers before handing a spec to Vega-Lite. */
export function cleanSpec(spec: Spec): Spec {
  const s = clone(spec);
  if (s.transform) s.transform = s.transform.map((t: Spec) => { const c = { ...t }; delete c.__topN; return c; });
  return s;
}
