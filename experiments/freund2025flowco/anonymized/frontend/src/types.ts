// Types named after design identifiers (see PLAN.md).

/** One pipeline step: a node of r2 carrying its r3 spec, r4 stub and r5 code. */
export interface StepNode {
  id: string;
  label: string;
  x: number | null;
  y: number | null;
  spec?: string; // r3: instruction language
  stub?: string; // r4: artifact formal
  code?: string; // r5: artifact formal
}

export interface Edge {
  source: string;
  target: string;
}

/** r2: artifact graph */
export interface Graph {
  nodes: StepNode[];
  edges: Edge[];
}

/** r1: artifact tabular */
export interface Dataset {
  name: string;
  shape: [number, number];
  columns: string[];
  dtypes: string[];
  rows: unknown[][];
}

export type Preview =
  | { kind: "table"; shape: [number, number]; columns: string[]; rows: unknown[][] }
  | { kind: "value"; value: unknown }
  | { kind: "object"; value: string }
  | { kind: "none" };

export interface NodeRecord {
  node: string;
  label: string;
  status: "ok" | "error" | "skipped";
  stdout: string;
  charts: string[];
  output?: Preview;
  error?: string;
}

/** r6 (record) + r7* (charts) */
export interface RunResult {
  job_id: string;
  version: number;
  cause: string;
  fatal?: string;
  nodes: NodeRecord[];
  charts: { node: string; label: string; url: string }[];
  errors: NodeRecord[];
}

/** P3 round: r8 error, r9 → r9_2 code, r10 result */
export interface DebugRound {
  id: string;
  status: "no_errors" | "fixed" | "still_failing";
  node?: string;
  error?: string;
  code_before?: string;
  code_after?: string;
  explanation?: string;
  result?: NodeRecord;
  remaining_errors?: number;
}

/** P4: r11 question, r12 code, r13 execution, r14* charts, r15 answer */
export interface AskItem {
  id: string;
  question: string;
  code: string;
  execution: { status: string; result?: Preview; stdout?: string; error?: string };
  charts: string[];
  answer: string;
}

/** P7 r18_1 text, r18_2 expanded, r19 code  /  P8 r22_1, r22_2, r23 */
export interface CheckItem {
  id: string;
  text: string;
  expanded: string;
  code: string;
}

/** r20 */
export interface TestRound {
  id: number;
  cause: string;
  version: number;
  fatal?: string;
  results: { id: string; status: "pass" | "fail" | "error"; message: string }[];
}

/** r24 */
export interface ProbeRound {
  id: number;
  version: number;
  fatal?: string;
  results: { id: string; verdict: string; message: string; metrics: Record<string, unknown> }[];
}

/** P9: r25 question → r26 categorical verdict */
export interface ChartCheck {
  id: string;
  question: string;
  charts: string[];
  verdict: "yes" | "no" | "unclear";
  reason: string;
}

export interface VersionMeta {
  version: number;
  cause: string;
  time: number;
}

export interface AppState {
  dataset: Dataset | null;
  graph: Graph;
  versions: VersionMeta[];
  run: RunResult | null;
  runs: { job_id: string; version: number; cause: string; time: number; errors: number }[];
  debug_log: DebugRound[];
  asks: AskItem[];
  tests: CheckItem[];
  test_rounds: TestRound[];
  probes: CheckItem[];
  probe_rounds: ProbeRound[];
  chart_checks: ChartCheck[];
  repair_strategies: Record<string, string>;
}
