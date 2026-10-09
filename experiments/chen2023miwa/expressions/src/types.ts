// Representations of the design, named after their identifiers.

/** input_data: artifact tabular */
export interface InputData {
  columns: string[];
  rows: string[][];
}

/** scraped_data (v1 from demonstration, v2 from a run): artifact tabular */
export interface DataTable {
  columns: string[];
  rows: Record<string, string>[];
}

export type ActionKind = 'scrape_text' | 'scrape_link' | 'click' | 'enter' | 'submit';

/** actions: instruction record (collection) — one demonstrated step */
export interface Action {
  id: string;
  kind: ActionKind;
  selector: string;
  pageUrl: string;
  /** scraped value, or literal value typed for `enter` */
  value: string;
  /** input_data column bound to an `enter` action */
  column?: string;
  /** output column name for scrape actions */
  field?: string;
  /** click/submit that leads to another page */
  navigates?: boolean;
}

export type TraceKind = ActionKind | 'goto';

/** trace: artifact tabular — one row per step */
export interface TraceRow {
  id: string;
  kind: TraceKind;
  selector: string;
  value: string;
  column: string;
  field: string;
  pageUrl: string;
  navigates: boolean;
}

/** script: artifact formal — program AST */
export type Stmt =
  | { id: string; kind: 'goto'; url: string }
  | { id: string; kind: 'enter'; selector: string; column?: string; literal?: string }
  | { id: string; kind: 'click'; selector: string; navigates: boolean }
  | { id: string; kind: 'submit'; selector: string }
  | { id: string; kind: 'scrape'; selector: string; attr: 'text' | 'href'; field: string; example?: string }
  | { id: string; kind: 'forEachRow'; body: Stmt[] }
  | { id: string; kind: 'forEachElement'; collection: string; body: Stmt[]; example?: string }
  | { id: string; kind: 'paginate'; next: string; maxPages: number; body: Stmt[] };

export type Script = Stmt[];

/** a clickable phrase inside the explanation, bound to a page selector */
export interface Entity {
  text: string;
  selector: string;
}

/** explanation: artifact language — one line per statement */
export interface ExplLine {
  stmtId: string;
  depth: number;
  parts: (string | Entity)[];
}
export type Explanation = ExplLine[];

/** matched_elements: selection spatial */
export interface MatchedElements {
  selector: string;
  count: number;
  rects: { x: number; y: number; width: number; height: number }[];
}

/** step_result: artifact record */
export interface StepResult {
  stmtId: string;
  kind: Stmt['kind'];
  selector?: string;
  matched: number;
  value?: string;
  url: string;
  error?: string;
  /** element acted on (not serialized) */
  element?: Element | null;
  /** row emitted to the output table during this step, if any */
  emitted?: Record<string, string>[];
}

/** next_step: instruction categorical */
export type NextStep = 'step' | 'continue' | 'reset';

/** run_request: instruction categorical */
export type RunRequest = 'all_rows' | 'first_row';

/** alert: evaluation language */
export interface Alert {
  level: 'warning' | 'error' | 'info';
  message: string;
  selector?: string;
}

/** one version of the editable program (process 4) */
export interface ProgramVersion {
  version: number;
  trace: TraceRow[];
  script: Script;
  explanation: Explanation;
}
