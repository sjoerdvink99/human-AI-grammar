// tool_1 extract: turn a demonstrated action (actions) into a trace row, capturing the element path
// and the scraped value (scraped_data_1 is derived from these rows).
import type { Program } from './dsl.ts';
import { traceToStmt } from './synthesizer.ts';
import { TableBuilder, inputColumnName } from './table.ts';
import type { DataTable, DemoAction, InputData, TraceRow } from './types.ts';
import { stepsOf, textOf } from './xpath.ts';

let counter = 0;
export const newTraceId = () => `t${Date.now().toString(36)}${(++counter).toString(36)}`;

/** The element a click "means": the nearest interactive ancestor, else the element itself. */
export function clickTarget(el: Element): Element {
  return el.closest('a,button,input,select,textarea,label,summary') ?? el;
}

export function extract(action: DemoAction, input: InputData | null): TraceRow {
  const row: TraceRow = { id: newTraceId(), type: action.type, url: action.url };
  if (action.element) row.steps = stepsOf(action.element);
  if (action.type === 'scrape' && action.element) row.value = textOf(action.element);
  if (action.type === 'enter' && action.source) {
    row.source = action.source;
    row.value =
      action.source.type === 'literal'
        ? action.source.text
        : input?.rows[action.source.row ?? 0]?.[action.source.column] ?? '';
  }
  return row;
}

/** scraped_data_1: values collected during the demonstration, laid out with the script's columns. */
export function demoTable(trace: TraceRow[], program: Program | null): DataTable {
  const map = program ? traceToStmt(program) : new Map();
  const b = new TableBuilder();
  for (const r of trace) {
    if (r.type === 'scrape') {
      const s = map.get(r.id);
      b.add(s && s.kind === 'scrape' ? s.column : r.steps?.at(-1)?.label ?? 'value', r.value ?? '');
    } else if (r.type === 'enter' && r.source?.type === 'column') {
      b.add(inputColumnName(r.source.column), r.value ?? '', true);
    }
  }
  return b.table();
}

/** Next unused input row for a column: the number of earlier enter actions that used that column. */
export function nextRowFor(trace: TraceRow[], column: string): number {
  return trace.filter((r) => r.type === 'enter' && r.source?.type === 'column' && r.source.column === column).length;
}
