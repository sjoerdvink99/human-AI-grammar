// Typed application state, named after the design's identifiers (without version suffix).

/** input_data: optional uploaded table of values to enter into forms. */
export interface InputData {
  name: string;
  columns: string[];
  rows: Record<string, string>[];
}

export type ActionType = 'goto' | 'scrape' | 'click' | 'enter' | 'goBack';

/** One step of an absolute or relative element path, with a human label of that element. */
export interface Step {
  tag: string;
  /** 1-based position among same-tag siblings; null means "every such element" (a collection). */
  index: number | null;
  label: string;
}

/** actions: a raw demonstrated action as captured from the page (before extraction). */
export interface DemoAction {
  type: ActionType;
  url: string;
  element?: Element;
  /** enter: where the typed value comes from */
  source?: EnterSource;
}

export type EnterSource =
  | { type: 'column'; column: string; row: number | null } // row null = current row of the enclosing data loop
  | { type: 'literal'; text: string };

/** trace: one row of the recorded demonstration trace (tabular). */
export interface TraceRow {
  id: string;
  type: ActionType;
  url: string;
  /** absolute element path, one Step per ancestor, html first */
  steps?: Step[];
  /** scraped text (scrape) or entered text (enter) as observed during the demonstration */
  value?: string;
  source?: EnterSource;
}

/** scraped_data: rows and columns of collected values. */
export interface DataTable {
  columns: string[];
  rows: Record<string, string>[];
}

/** alert: a warning about a possible scraping problem (evaluation, language). */
export interface Alert {
  key: string;
  kind: 'missing-element' | 'duplicate-scrape' | 'empty-value' | 'inconsistent-format';
  message: string;
  stmtId?: string;
  traceIds?: string[];
}
