// Representations from design.json, named after their identifiers.

/** r1 (artifact tabular)* — a source table. r2 sketches and r15/r18 share the shape. */
export interface Table {
  name: string;
  columns: string[];
  rows: Record<string, unknown>[];
  /** original CSV text, sent to the Python tools for typed parsing (r1 only) */
  csv: string;
}

/** r2 (artifact tabular)* — a target-table sketch the user edits */
export interface ExampleTable {
  name: string;
  columns: string[];
  rows: string[][];
}

/** r3 (instruction record)* — output spec extracted from a sketch */
export interface OutputSpec {
  name: string;
  columns: { name: string; type: 'number' | 'date' | 'boolean' | 'text' | 'unknown'; examples: string[] }[];
}

/** r6 (instruction record)* */
export interface Question { id: string; question: string; options: string[] }
/** r7 (instruction record)* */
export interface Answer { id: string; question: string; answer: string }

/** r9 (artifact record) */
export interface Plan { steps: { id: number; title: string; description: string; inputs: string[]; output: string }[] }

/** r11 (evaluation record) */
export interface Evaluation {
  ok: boolean;
  errors: { kind: string; message: string; line?: number | null }[];
  warnings: string[];
  outputPreview: { columns: string[]; rows: Record<string, unknown>[]; rowCount: number } | null;
}

/** r15 (artifact tabular)* — an intermediate table from traced execution */
export interface Intermediate {
  name: string;
  inputs: string[];
  step: number | null;
  description: string;
  source?: boolean;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
}

/** r16 (artifact graph) */
export interface LineageNode { id: string; label: string; step: number | null; description: string; source: boolean; index: number; depth: number }
export interface Lineage { nodes: LineageNode[]; edges: { from: string; to: string }[] }

/** r10 version kept for compare / revert */
export interface CodeVersion { code: string; origin: string; at: number }
