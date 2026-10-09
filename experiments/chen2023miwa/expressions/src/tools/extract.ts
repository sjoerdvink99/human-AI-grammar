// tool_1 extract: actions_1* (+ input_data_1) -> trace_1 + scraped_data_1
import type { Action, DataTable, TraceRow } from '../types';

let counter = 0;
export const newId = (p: string) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

/**
 * Normalize recorded actions into a trace table. A `goto` row is inserted at the
 * start and whenever the page changed without a navigating click/submit
 * (e.g. the user typed an address or browsed without recording).
 */
export function extractTrace(actions: Action[]): TraceRow[] {
  const trace: TraceRow[] = [];
  let currentUrl: string | null = null;
  let expectNav = false;
  for (const a of actions) {
    if (currentUrl === null || (a.pageUrl !== currentUrl && !expectNav)) {
      trace.push({
        id: newId('t'), kind: 'goto', selector: '', value: a.pageUrl, column: '', field: '',
        pageUrl: a.pageUrl, navigates: true,
      });
    }
    currentUrl = a.pageUrl;
    expectNav = false;
    trace.push({
      id: a.id,
      kind: a.kind,
      selector: a.selector,
      value: a.value,
      column: a.column ?? '',
      field: a.field ?? '',
      pageUrl: a.pageUrl,
      navigates: !!a.navigates,
    });
    if (a.navigates) expectNav = true;
  }
  return trace;
}

/**
 * Collects scraped values into rows. A new row starts when a field repeats —
 * the same rule the executor uses, so demonstration and run tables line up.
 */
export class RowBuilder {
  rows: Record<string, string>[] = [];
  columns: string[] = [];
  private current: Record<string, string> = {};
  constructor(private prefix: Record<string, string> = {}) {}

  setPrefix(prefix: Record<string, string>) {
    this.prefix = prefix;
  }
  put(field: string, value: string): Record<string, string>[] {
    const out: Record<string, string>[] = [];
    if (field in this.current) out.push(...this.flush());
    this.current[field] = value;
    return out;
  }
  flush(): Record<string, string>[] {
    if (!Object.keys(this.current).length) return [];
    const row = { ...this.prefix, ...this.current };
    for (const k of Object.keys(row)) if (!this.columns.includes(k)) this.columns.push(k);
    this.rows.push(row);
    this.current = {};
    return [row];
  }
  table(): DataTable {
    return { columns: [...this.columns], rows: [...this.rows] };
  }
}

export function extractScrapedData(trace: TraceRow[]): DataTable {
  const b = new RowBuilder();
  for (const t of trace) {
    if (t.kind === 'scrape_text' || t.kind === 'scrape_link') b.put(t.field || 'value', t.value);
  }
  b.flush();
  return b.table();
}

export function extract(actions: Action[]): { trace: TraceRow[]; scrapedData: DataTable } {
  const trace = extractTrace(actions);
  return { trace, scrapedData: extractScrapedData(trace) };
}
