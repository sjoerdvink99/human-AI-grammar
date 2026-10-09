import { applyLF } from './lf';
import type { LabelingFunction, Prediction, Row, Span, Vote } from './types';

export interface Firing {
  lfIndex: number;
  label: string;
  spans: Array<[number, number]>;
}

/** tool_2 match, core: apply each LF to each row. firings[rowIndex] lists the LFs that fire. */
export function applyAll(lfs: LabelingFunction[], rows: Row[]): Firing[][] {
  return rows.map((row) => {
    const out: Firing[] = [];
    lfs.forEach((lf, j) => {
      const r = applyLF(lf.code, row.text);
      if (r) out.push({ lfIndex: j, label: r.label, spans: r.spans });
    });
    return out;
  });
}

/** P2 tool_2 match: r8 + r6 → r9, phrases in each row that support its predicted label. */
export function evidenceSpans(rows: Row[], lfs: LabelingFunction[], predictions: Prediction[]): Span[] {
  const pred = new Map(predictions.map((p) => [p.rowId, p]));
  const firings = applyAll(lfs, rows);
  const out: Span[] = [];
  rows.forEach((row, i) => {
    const p = pred.get(row.id);
    if (!p || p.abstain) return;
    for (const f of firings[i]) {
      if (f.label !== p.label) continue;
      for (const [s, e] of f.spans) out.push({ rowId: row.id, start: s, end: e, text: row.text.slice(s, e), lfId: lfs[f.lfIndex].id });
    }
  });
  return out;
}

/** P5 tool_2 match: r6_2 (an edited LF) → r14 character ranges where it fires. */
export function matchSpans(rows: Row[], lf: LabelingFunction): Span[] {
  const out: Span[] = [];
  for (const row of rows) {
    const r = applyLF(lf.code, row.text);
    if (!r) continue;
    if (r.spans.length === 0) out.push({ rowId: row.id, start: 0, end: 0, text: '', lfId: lf.id });
    for (const [s, e] of r.spans) out.push({ rowId: row.id, start: s, end: e, text: row.text.slice(s, e), lfId: lf.id });
  }
  return out;
}

/** P6 tool_2 match: r15 (one LF) → r16 ids of rows it covers. */
export function coveredRows(rows: Row[], lf: LabelingFunction): string[] {
  return rows.filter((row) => applyLF(lf.code, row.text) !== null).map((r) => r.id);
}

/** P10 tool_2 match: r5 → r28 every LF vote on every row. */
export function lfVotes(rows: Row[], lfs: LabelingFunction[]): Vote[] {
  const firings = applyAll(lfs, rows);
  const out: Vote[] = [];
  rows.forEach((row, i) => firings[i].forEach((f) => out.push({ rowId: row.id, lfId: lfs[f.lfIndex].id, label: f.label })));
  return out;
}
