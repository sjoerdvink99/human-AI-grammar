import type { FlowItem } from '../types';

const VAR_RE = /(?<!\\)\{([A-Za-z_][\w ]*)\}/g;
const META_RE = /(?<!\\)\{#([A-Za-z_][\w ]*)\}/g;

/** Template variables `{name}` (metavariable references `{#name}` are excluded). */
export function templateVars(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(VAR_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export function fillTemplate(template: string, vars: Record<string, string>, metavars: Record<string, string> = {}): string {
  return template
    .replace(META_RE, (whole, name) => (name in metavars ? metavars[name] : name in vars ? vars[name] : whole))
    .replace(VAR_RE, (whole, name) => (name in vars ? vars[name] : whole))
    .replace(/\\([{}])/g, '$1');
}

export interface Combination {
  vars: Record<string, string>;
  metavars: Record<string, string>;
  items: Record<string, FlowItem>;
}

/**
 * tool compose: the cross product of the values of every variable. Variables fed by the same table
 * are zipped row by row (a benchmark row stays together). Combinations whose carried-over variables
 * disagree (two upstream responses from different upstream settings) are dropped.
 */
export function combine(varNames: string[], inputs: Record<string, FlowItem[]>): Combination[] {
  type Dim = { names: string[]; options: Record<string, FlowItem>[] };
  const dims: Dim[] = [];
  const tableGroups = new Map<string, string[]>();
  for (const name of varNames) {
    const items = inputs[name] ?? [];
    const table = items[0]?.row?.table;
    if (table && items.every((i) => i.row?.table === table)) {
      tableGroups.set(table, [...(tableGroups.get(table) ?? []), name]);
    } else {
      dims.push({ names: [name], options: items.map((it) => ({ [name]: it })) });
    }
  }
  for (const names of tableGroups.values()) {
    const rows = new Map<number, Record<string, FlowItem>>();
    for (const name of names)
      for (const it of inputs[name]) {
        const r = rows.get(it.row!.index) ?? {};
        r[name] = it;
        rows.set(it.row!.index, r);
      }
    dims.push({ names, options: [...rows.values()].filter((r) => names.every((n) => r[n])) });
  }

  let combos: Combination[] = [{ vars: {}, metavars: {}, items: {} }];
  for (const dim of dims) {
    const next: Combination[] = [];
    for (const c of combos)
      for (const opt of dim.options) {
        const merged = mergeCombination(c, opt);
        if (merged) next.push(merged);
      }
    combos = next;
  }
  return combos;
}

function mergeCombination(c: Combination, opt: Record<string, FlowItem>): Combination | null {
  const vars = { ...c.vars };
  const metavars = { ...c.metavars };
  for (const item of Object.values(opt)) {
    for (const [k, v] of Object.entries(item.vars)) {
      if (k in vars && vars[k] !== v && !(k in opt)) return null;
      if (!(k in opt)) vars[k] = v;
    }
    for (const [k, v] of Object.entries(item.metavars)) {
      if (k in metavars && metavars[k] !== v) return null;
      metavars[k] = v;
    }
  }
  for (const [name, item] of Object.entries(opt)) vars[name] = item.text;
  return { vars, metavars, items: { ...c.items, ...opt } };
}

/** Process 3: inner templates (values containing `{var}`) instantiated with their upstream values. */
export function fillInnerTemplates(values: string[], inputs: Record<string, FlowItem[]>): FlowItem[] {
  const out: FlowItem[] = [];
  for (const value of values) {
    const names = templateVars(value);
    if (names.length === 0) {
      out.push({ text: value, vars: {}, metavars: {} });
      continue;
    }
    for (const c of combine(names, inputs)) {
      out.push({ text: fillTemplate(value, c.vars, c.metavars), vars: c.vars, metavars: c.metavars });
    }
  }
  return out;
}
