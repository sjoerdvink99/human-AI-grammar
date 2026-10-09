/** grouping helpers shared by inspector (r8) and charts (r24, r28, r37, r43, r48, r50) */
import type { EvaluatedRecord, ResponseRecord } from '../types';

export const MODEL_KEY = '$model';

export function groupKey(r: ResponseRecord, by: string): string {
  if (!by) return 'all';
  if (by === MODEL_KEY) return r.model;
  return r.vars[by] ?? r.metavars[by] ?? '(none)';
}

export function groupOptions(records: ResponseRecord[]): { value: string; label: string }[] {
  const vars = [...new Set(records.flatMap((r) => Object.keys(r.vars)))];
  const metas = [...new Set(records.flatMap((r) => Object.keys(r.metavars)))].filter((m) => !vars.includes(m));
  return [
    { value: '', label: '(none)' },
    { value: MODEL_KEY, label: 'model' },
    ...vars.map((v) => ({ value: v, label: `{${v}}` })),
    ...metas.map((m) => ({ value: m, label: `#${m}` })),
  ];
}

export function groupBy<T extends ResponseRecord>(records: T[], by: string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of records) {
    const k = groupKey(r, by);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return [...m.entries()];
}

/** default group for evaluator charts: the first variable that varies, else model */
export function defaultGroup(records: ResponseRecord[]): string {
  const vars = [...new Set(records.flatMap((r) => Object.keys(r.vars)))];
  for (const v of vars) if (new Set(records.map((r) => r.vars[v])).size > 1) return v;
  return MODEL_KEY;
}

export interface GroupStat {
  key: string;
  records: EvaluatedRecord[];
  values: number[];
  mean: number | null;
  passRate: number | null;
}

export function stats(records: EvaluatedRecord[], by: string): GroupStat[] {
  return groupBy(records, by).map(([key, rs]) => {
    const cat = rs.filter((r) => r.eval.kind === 'categorical' && (r.eval.value === 'pass' || r.eval.value === 'fail'));
    const values = rs.map((r) => r.eval.value).filter((v): v is number => typeof v === 'number');
    return {
      key,
      records: rs,
      values,
      mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
      passRate: cat.length ? cat.filter((r) => r.eval.value === 'pass').length / cat.length : null,
    };
  });
}
