// Validation of step answers against the table context, and the fields available after each step.
import {
  type AggOp,
  type Channel,
  type FieldType,
  type FilterOp,
  MARKS,
  STEP_NAMES,
  type StepAnswer,
  type StepName,
  type TableContext,
} from './types.ts';

const FILTER_OPS: FilterOp[] = ['=', '!=', '>', '<', '>=', '<=', 'in', 'contains'];
const AGG_OPS: AggOp[] = ['count', 'sum', 'mean', 'median', 'min', 'max', 'distinct'];
const TYPES: FieldType[] = ['quantitative', 'nominal', 'ordinal', 'temporal'];

/** Fields (with types) that exist after applying the prefix of steps. */
export function availableFields(ctx: TableContext, prefix: StepAnswer[]): Map<string, FieldType> {
  let fields = new Map<string, FieldType>(ctx.columns.map((c) => [c.name, c.type]));
  for (const s of prefix) {
    // after step 1 only the selected columns remain available
    if (s.step === 'columns') fields = new Map(s.columns.filter((c) => fields.has(c)).map((c) => [c, fields.get(c)!]));
    if (s.step === 'aggregate' && (s.aggregate || s.groupby.length)) {
      const next = new Map<string, FieldType>();
      for (const g of s.groupby) if (fields.has(g)) next.set(g, fields.get(g)!);
      if (s.aggregate) next.set(s.aggregate.as, 'quantitative');
      fields = next;
    }
  }
  return fields;
}

export class StepError extends Error {}

/** Validates and normalises a raw (model or human) answer for a step. Throws StepError. */
export function validateStep(step: StepName, raw: any, ctx: TableContext, prefix: StepAnswer[]): StepAnswer {
  if (!raw || typeof raw !== 'object') throw new StepError('answer must be an object');
  const fields = availableFields(ctx, prefix);
  const tableCols = new Set(ctx.columns.map((c) => c.name));
  const need = (f: unknown, where: string, set: Set<string> | Map<string, unknown> = fields) => {
    if (typeof f !== 'string' || !set.has(f)) throw new StepError(`${where}: unknown field "${String(f)}"`);
    return f;
  };
  switch (step) {
    case 'columns': {
      const cols = Array.isArray(raw.columns) ? raw.columns : null;
      if (!cols || cols.length === 0) throw new StepError('columns: choose at least one column');
      return { step, columns: [...new Set(cols.map((c: unknown) => need(c, 'columns', tableCols)))] as string[] };
    }
    case 'filter': {
      const filters = Array.isArray(raw.filters) ? raw.filters : [];
      return {
        step,
        filters: filters.map((f: any) => {
          need(f?.field, 'filter');
          if (!FILTER_OPS.includes(f.op)) throw new StepError(`filter: unknown operator "${f.op}"`);
          if (f.value === undefined || f.value === null) throw new StepError('filter: missing value');
          if (f.op === 'in' && !Array.isArray(f.value)) f.value = [f.value];
          return { field: f.field, op: f.op, value: f.value };
        }),
      };
    }
    case 'aggregate': {
      const groupby = (Array.isArray(raw.groupby) ? raw.groupby : []).map((g: unknown) => need(g, 'groupby'));
      let aggregate = null;
      if (raw.aggregate) {
        const a = raw.aggregate;
        if (!AGG_OPS.includes(a.op)) throw new StepError(`aggregate: unknown op "${a.op}"`);
        if (a.op !== 'count') need(a.field, 'aggregate');
        if (a.op !== 'count' && a.op !== 'distinct' && fields.get(a.field) !== 'quantitative')
          throw new StepError(`aggregate: ${a.op} needs a quantitative field`);
        const as = typeof a.as === 'string' && a.as.trim() ? a.as.trim() : a.op === 'count' ? 'count' : `${a.op}_${a.field}`;
        if (groupby.includes(as)) throw new StepError('aggregate: output name clashes with a group field');
        aggregate = { op: a.op, ...(a.op !== 'count' ? { field: a.field } : {}), as };
      }
      return { step, groupby, aggregate };
    }
    case 'sort': {
      let sort = null;
      if (raw.sort) {
        need(raw.sort.field, 'sort');
        const order = raw.sort.order === 'ascending' ? 'ascending' : 'descending';
        sort = { field: raw.sort.field as string, order } as const;
      }
      const limit = raw.limit == null ? null : Number(raw.limit);
      if (limit !== null && (!Number.isInteger(limit) || limit <= 0)) throw new StepError('sort: limit must be a positive integer');
      if (limit !== null && !sort) throw new StepError('sort: a limit needs a sort field');
      return { step, sort, limit };
    }
    case 'mark': {
      if (!MARKS.includes(raw.mark)) throw new StepError(`mark: must be one of ${MARKS.join(', ')}`);
      return { step, mark: raw.mark };
    }
    case 'encoding': {
      const mark = (prefix.find((s) => s.step === 'mark') as { mark: string } | undefined)?.mark;
      const ch = (c: any, name: string): Channel | undefined => {
        if (c == null) return undefined;
        need(c.field, name);
        const type: FieldType = TYPES.includes(c.type) ? c.type : fields.get(c.field)!;
        return { field: c.field, type };
      };
      const out: StepAnswer = { step, x: ch(raw.x, 'x'), y: ch(raw.y, 'y'), color: ch(raw.color, 'color'), theta: ch(raw.theta, 'theta') };
      for (const k of ['x', 'y', 'color', 'theta'] as const) if (!out[k]) delete out[k];
      if (mark === 'arc') {
        if (!out.theta) throw new StepError('encoding: an arc (pie) chart needs theta');
      } else if (!out.x && !out.y) throw new StepError('encoding: needs x or y');
      return out;
    }
  }
}

export function stepIndex(step: StepName) {
  return STEP_NAMES.indexOf(step);
}

/** One-line human-readable summary of a step answer. */
export function describeStep(s: StepAnswer): string {
  switch (s.step) {
    case 'columns':
      return s.columns.join(', ');
    case 'filter':
      return s.filters.length ? s.filters.map((f) => `${f.field} ${f.op} ${JSON.stringify(f.value)}`).join(' and ') : 'no filter';
    case 'aggregate':
      return s.aggregate
        ? `${s.aggregate.op}(${s.aggregate.field ?? '*'}) as ${s.aggregate.as}${s.groupby.length ? ` by ${s.groupby.join(', ')}` : ''}`
        : s.groupby.length
          ? `group by ${s.groupby.join(', ')}`
          : 'no aggregation';
    case 'sort':
      return s.sort ? `${s.sort.field} ${s.sort.order}${s.limit ? `, top ${s.limit}` : ''}` : 'no sorting';
    case 'mark':
      return s.mark;
    case 'encoding':
      return (['x', 'y', 'color', 'theta'] as const)
        .filter((k) => s[k])
        .map((k) => `${k}: ${s[k]!.field} (${s[k]!.type[0].toUpperCase()})`)
        .join(' · ');
  }
}
