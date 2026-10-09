// Orchestration of processes 1–7 from design.json. Each step reports to the trace
// so the user sees which transformation is running.
import { api } from "./api";
import {
  decomposeSpec,
  extractChartContext,
  extractChartError,
  extractSummary,
  normalizeSpec,
  validateSpec,
} from "../../shared/tools";
import { sanitizeWidget } from "../../shared/widgetTools";
import type { ChartSpec, DataSummary, Dataset, Validation, Widget } from "../../shared/types";

export type Trace = (process: number, step: string, actor: string, status: "running" | "done" | "failed", detail?: string) => void;

async function step<T>(trace: Trace, p: number, name: string, actor: string, fn: () => Promise<T> | T, detail?: (r: T) => string): Promise<T> {
  trace(p, name, actor, "running");
  try {
    const r = await fn();
    trace(p, name, actor, "done", detail?.(r));
    return r;
  } catch (e) {
    trace(p, name, actor, "failed", (e as Error).message);
    throw e;
  }
}

const sample = (d: Dataset) => d.rows.slice(0, 5);

// ---------------------------------------------------------------- Process 1

/** P1: dataset_1 -[tool_1 extract]-> data_summary_1 -[model expand]~-> data_summary_2 */
export async function summarizeDataset(
  dataset: Dataset,
  trace: Trace,
  onSummary1: (s: DataSummary) => void,
  p = 1,
): Promise<DataSummary> {
  const summary1 = await step(trace, p, "profile columns (data_summary_1)", "tool_1 extract", () => extractSummary(dataset));
  onSummary1(summary1);
  try {
    return await step(trace, p, "enrich summary (data_summary_2)", "model expand ~", () => api.expandSummary(summary1, sample(dataset)));
  } catch {
    // Keep the statistical profile if the model is unavailable.
    return summary1;
  }
}

// ---------------------------------------------------------------- Processes 2, 6, 7

export interface ChartResult {
  spec: ChartSpec;
  validation: Validation;
  explanation: string;
  attempts: { label: string; spec: ChartSpec; validation: Validation }[];
}

/** P2 (+ P6 repair and P7 retry when validation fails). */
export async function createChart(dataset: Dataset, summary: DataSummary, chartPrompt: string, trace: Trace): Promise<ChartResult> {
  const attempts: ChartResult["attempts"] = [];
  const gen = await step(trace, 2, "write chart spec (chart_spec_1)", "model generate ~", () =>
    api.generateChart(summary, sample(dataset), chartPrompt),
  );
  const spec1 = normalizeSpec(gen.spec);
  const validation1 = await step(trace, 2, "validate spec (chart_validation_1)", "tool_2 evaluate", () => validateSpec(spec1, summary), okText);
  attempts.push({ label: "chart_spec_1", spec: spec1, validation: validation1 });
  if (validation1.valid) return { spec: spec1, validation: validation1, explanation: gen.explanation, attempts };

  // Process 6: repair.
  const chartError = await step(trace, 6, "describe errors (chart_error_1)", "tool_2 extract", () => extractChartError(validation1));
  const repaired = await step(trace, 6, "repair spec (repaired_chart_spec_1)", "model modify ~", () =>
    api.repairChart(summary, chartPrompt, spec1, chartError),
  );
  const repairedSpec = normalizeSpec(repaired.spec);
  const repairValidation = await step(trace, 6, "validate repair (repair_validation_1)", "tool_2 evaluate", () => validateSpec(repairedSpec, summary), okText);
  attempts.push({ label: "repaired_chart_spec_1", spec: repairedSpec, validation: repairValidation });
  if (repairValidation.valid) return { spec: repairedSpec, validation: repairValidation, explanation: repaired.explanation, attempts };

  // Process 7: regenerate from scratch.
  const retried = await step(trace, 7, "regenerate spec (retried_chart_spec_1)", "model generate ~", () =>
    api.retryChart(summary, chartPrompt, repairedSpec, repairValidation),
  );
  const retriedSpec = normalizeSpec(retried.spec);
  const retryValidation = await step(trace, 7, "validate retry (retry_validation_1)", "tool_2 evaluate", () => validateSpec(retriedSpec, summary), okText);
  attempts.push({ label: "retried_chart_spec_1", spec: retriedSpec, validation: retryValidation });
  return { spec: retriedSpec, validation: retryValidation, explanation: retried.explanation, attempts };
}

function okText(v: Validation): string {
  return v.valid ? `valid${v.warnings.length ? ` (${v.warnings.length} warnings)` : ""}` : v.errors.join("; ");
}

// ---------------------------------------------------------------- Process 3

/** P3: imported_spec_1 -[tool_5 decompose]-> dataset_1 + chart_spec_1 -> summary -> render */
export async function importSpec(imported: unknown, trace: Trace) {
  const { dataset, spec } = await step(trace, 3, "split spec into data + chart (dataset_1, chart_spec_1)", "tool_5 decompose", () =>
    decomposeSpec(imported),
  );
  return { dataset, spec };
}

// ---------------------------------------------------------------- Processes 4 and 5

let widgetCounter = 0;
const newWidgetId = () => `w${++widgetCounter}`;

/** P4: edit_prompt_1 -> chart_context_1 -> chart_spec_2 -> chart_validation_2 -> widget code -> widget_1 */
export async function editChart(
  dataset: Dataset,
  summary: DataSummary,
  spec: ChartSpec,
  editPrompt: string,
  trace: Trace,
): Promise<{ spec: ChartSpec; validation: Validation; explanation: string; widget?: Widget; widgetError?: string }> {
  const context = await step(trace, 4, "extract chart context (chart_context_1)", "tool_2 extract", () => extractChartContext(spec, summary));
  const modified = await step(trace, 4, "edit spec (chart_spec_2)", "model modify ~", () =>
    api.modifyChart(summary, sample(dataset), spec, context, editPrompt),
  );
  const spec2 = normalizeSpec(modified.spec);
  const validation2 = await step(trace, 4, "validate edit (chart_validation_2)", "tool_2 evaluate", () => validateSpec(spec2, summary), okText);
  if (!validation2.valid) throw new Error(`The edited spec is invalid: ${validation2.errors.join("; ")}`);
  try {
    const context2 = extractChartContext(spec2, summary);
    const raw = await step(trace, 4, "write widget (widget_html_1, widget_callback_1)", "model generate ~", () =>
      api.generateWidget({ mode: "edit", summary, sampleRows: sample(dataset), spec: spec2, context: context2, prompt: editPrompt, validation: validation2 }),
    );
    const code = await step(trace, 4, "sanitize widget (widget_html_2, widget_callback_2)", "tool_3 modify", () => sanitizeWidget(raw));
    const widget: Widget = { ...code, id: newWidgetId(), kind: "edit", prompt: editPrompt, active: false, values: {} };
    trace(4, "mount widget (widget_1)", "tool_5 compose", "done");
    return { spec: spec2, validation: validation2, explanation: modified.explanation, widget };
  } catch (e) {
    return { spec: spec2, validation: validation2, explanation: modified.explanation, widgetError: (e as Error).message };
  }
}

/** P5: widget_prompt_1 -> chart_context_1 -> requested widget code -> requested_widget_1 */
export async function requestWidget(dataset: Dataset, summary: DataSummary, spec: ChartSpec, widgetPrompt: string, trace: Trace): Promise<Widget> {
  const context = await step(trace, 5, "extract chart context (chart_context_1)", "tool_2 extract", () => extractChartContext(spec, summary));
  const raw = await step(trace, 5, "write widget (requested_widget_html_1, …callback_1)", "model generate ~", () =>
    api.generateWidget({ mode: "requested", summary, sampleRows: sample(dataset), spec, context, prompt: widgetPrompt }),
  );
  const code = await step(trace, 5, "sanitize widget (requested_widget_html_2, …callback_2)", "tool_3 modify", () => sanitizeWidget(raw));
  trace(5, "mount widget (requested_widget_1)", "tool_5 compose", "done");
  return { ...code, id: newWidgetId(), kind: "requested", prompt: widgetPrompt, active: false, values: {} };
}
