// One prompt per model operation in design.json. Each function receives only the
// representations present in the state before that operation.
import { callModel } from "./model";
import type { ChartContext, ChartSpec, DataSummary, Row, Validation, WidgetCode } from "../shared/types";

const SPEC_RULES = `Rules for the Vega-Lite spec:
- Use Vega-Lite v5 JSON. Set "data": {"name": "table"}; never inline data or use data.url.
- Only reference fields that are dataset columns, or fields you create yourself with a "transform" ("as").
- Give every encoding a "type" (quantitative, temporal, nominal, ordinal).
- Dates such as "2025-01-01" are UTC: for temporal fields use UTC time units (e.g. "timeUnit": "utcyearmonth") or "scale": {"type": "utc"} so dates do not shift by time zone.
- Include a short "title". Prefer "width": "container" and "height": 320 for single views.
- Return the complete spec, not a fragment.`;

const SPEC_SCHEMA = {
  type: "object",
  properties: {
    spec: { type: "object", description: "Complete Vega-Lite v5 spec" },
    explanation: { type: "string", description: "One sentence describing the chart" },
  },
  required: ["spec", "explanation"],
};

function datasetBlock(summary: DataSummary, sampleRows: Row[]): string {
  return `DATA SUMMARY (data_summary):\n${JSON.stringify(summary, null, 1)}\n\nFIRST ROWS (dataset):\n${JSON.stringify(sampleRows.slice(0, 5))}`;
}

function requireSpec(out: { spec?: unknown; explanation?: string }): { spec: ChartSpec; explanation: string } {
  if (!out || !out.spec || typeof out.spec !== "object" || Array.isArray(out.spec)) throw new Error("Model did not return a spec object.");
  return { spec: out.spec as ChartSpec, explanation: String(out.explanation ?? "") };
}

// ---------------------------------------------------------------- P1/P3 [model expand]~

export async function expandSummary(summary: DataSummary, sampleRows: Row[]): Promise<DataSummary> {
  const out = await callModel<{
    description: string;
    columns: { name: string; description: string; semanticType: string }[];
    suggestedPrompts: string[];
  }>({
    step: "model expand (data_summary_1 -> data_summary_2)",
    system:
      "You are a data analyst. You enrich a statistical profile of a table with meaning. Be concise and factual; only describe what the data supports.",
    prompt: `Enrich this data summary.
- "description": 1–2 sentences on what the dataset is about.
- For EVERY column (use the exact column names): a one-sentence "description" and a short "semanticType" (e.g. "year", "currency", "country", "identifier", "count", "category", "date", "percentage").
- "suggestedPrompts": 3 short chart requests a user might type for this data.

${datasetBlock(summary, sampleRows)}`,
    schema: {
      type: "object",
      properties: {
        description: { type: "string" },
        columns: {
          type: "array",
          items: {
            type: "object",
            properties: { name: { type: "string" }, description: { type: "string" }, semanticType: { type: "string" } },
            required: ["name", "description", "semanticType"],
          },
        },
        suggestedPrompts: { type: "array", items: { type: "string" } },
      },
      required: ["description", "columns", "suggestedPrompts"],
    },
  });
  // Validation: the expansion may only annotate existing columns; it never changes the statistics.
  const byName = new Map((out.columns ?? []).map((c) => [c.name, c]));
  return {
    ...summary,
    description: String(out.description ?? "").slice(0, 600),
    suggestedPrompts: (out.suggestedPrompts ?? []).filter((p) => typeof p === "string").slice(0, 5),
    columns: summary.columns.map((c) => {
      const m = byName.get(c.name);
      return m ? { ...c, description: String(m.description).slice(0, 300), semanticType: String(m.semanticType).slice(0, 40) } : c;
    }),
    expanded: true,
  };
}

// ---------------------------------------------------------------- P2 [model generate]~

export async function generateChart(summary: DataSummary, sampleRows: Row[], chartPrompt: string) {
  return requireSpec(
    await callModel({
      step: "model generate (chart_prompt_1 -> chart_spec_1)",
      system: "You write Vega-Lite v5 chart specifications from natural-language requests.",
      prompt: `Write a Vega-Lite spec that answers the user's request.\n\n${SPEC_RULES}\n\n${datasetBlock(summary, sampleRows)}\n\nREQUEST (chart_prompt):\n${chartPrompt}`,
      schema: SPEC_SCHEMA,
    }),
  );
}

// ---------------------------------------------------------------- P6 [model modify]~ (repair)

export async function repairChart(summary: DataSummary, chartPrompt: string, spec: ChartSpec, chartError: string) {
  return requireSpec(
    await callModel({
      step: "model modify (chart_spec_1 + chart_error_1 -> repaired_chart_spec_1)",
      system: "You fix invalid Vega-Lite v5 specifications. Change as little as needed to fix the listed errors.",
      prompt: `This spec was written for the request below but failed validation. Fix it.\n\n${SPEC_RULES}\n\nDATA SUMMARY (data_summary):\n${JSON.stringify(summary, null, 1)}\n\nREQUEST (chart_prompt):\n${chartPrompt}\n\nSPEC (chart_spec):\n${JSON.stringify(spec, null, 1)}\n\nERRORS (chart_error):\n${chartError}`,
      schema: SPEC_SCHEMA,
    }),
  );
}

// ---------------------------------------------------------------- P7 [model generate]~ (retry)

export async function retryChart(summary: DataSummary, chartPrompt: string, repairedSpec: ChartSpec, repairValidation: Validation) {
  return requireSpec(
    await callModel({
      step: "model generate (repaired_chart_spec_1 + repair_validation_1 -> retried_chart_spec_1)",
      system: "You write Vega-Lite v5 chart specifications. Previous attempts failed; start over with a simpler, robust design.",
      prompt: `Two attempts at this chart failed validation. Write a NEW spec from scratch, simpler than the failed one, that still answers the request. Avoid the mistakes listed.\n\n${SPEC_RULES}\n\nDATA SUMMARY (data_summary):\n${JSON.stringify(summary, null, 1)}\n\nREQUEST (chart_prompt):\n${chartPrompt}\n\nFAILED SPEC (repaired_chart_spec):\n${JSON.stringify(repairedSpec, null, 1)}\n\nVALIDATION ERRORS (repair_validation):\n${repairValidation.errors.join("\n")}`,
      schema: SPEC_SCHEMA,
    }),
  );
}

// ---------------------------------------------------------------- P4 [model modify]~

export async function modifyChart(summary: DataSummary, sampleRows: Row[], spec: ChartSpec, context: ChartContext, editPrompt: string) {
  return requireSpec(
    await callModel({
      step: "model modify (chart_spec_1 + edit_prompt_1 -> chart_spec_2)",
      system: "You edit Vega-Lite v5 chart specifications according to a user's instruction. Keep everything the user did not ask to change.",
      prompt: `Apply the edit to the current chart. If the edit asks for interactivity (a slider, dropdown, toggle, filter...), make the spec ready for it: the interactive control itself will be built separately as an HTML widget that can change the spec and filter the data rows, so do NOT add Vega-Lite "bind" inputs, params, or row filters for it — just make sure the fields and encodings the control will change are present.\n\n${SPEC_RULES}\n\n${datasetBlock(summary, sampleRows)}\n\nCHART CONTEXT (chart_context):\n${JSON.stringify(context, null, 1)}\n\nCURRENT SPEC (chart_spec):\n${JSON.stringify(spec, null, 1)}\n\nEDIT (edit_prompt):\n${editPrompt}`,
      schema: SPEC_SCHEMA,
    }),
  );
}

// ---------------------------------------------------------------- P4/P5 [model generate]~ (widget)

const WIDGET_CONTRACT = `A widget is an HTML fragment plus a JavaScript callback.

HTML ("html"):
- Plain HTML controls only: <label>, <input> (range, number, checkbox, radio, text, date), <select>/<option>, <button>, <div>, <span>, <fieldset>, <legend>.
- Every control MUST have a "name" attribute; its current value is passed to the callback under that name. Radios share a name. Checkbox values arrive as true/false; range/number as numbers.
- Set sensible initial values (value=, selected, checked) that match the current chart. For a <span data-show="NAME"></span>, the runtime shows the live value of control NAME.
- No <script>, no inline event handlers, no style attributes, no images, no links.

Callback ("callback"): the BODY of a JavaScript function with parameters (values, spec, ctx):
- values: object of the widget's current control values by name.
- spec: a deep copy of the current Vega-Lite spec (data is {"name":"table"}). You may change and return it.
- ctx: { columns: [{name, type, domain}] }.
- Return an object { spec?, transforms? }:
  - spec: the new Vega-Lite spec to render (for visual changes: mark, encodings, scales, colors, titles, sizes, Vega-Lite transforms).
  - transforms: a list of DATA transforms applied to the dataset before rendering (for filtering/sorting/limiting/aggregating rows). Allowed records:
    {"type":"filter","field":F,"op":"=="|"!="|"<"|"<="|">"|">="|"in"|"between"|"contains","value":V}   ("in"/"between" take arrays)
    {"type":"sort","field":F,"order":"ascending"|"descending"}
    {"type":"limit","n":N}
    {"type":"aggregate","groupby":[F...],"op":"count"|"sum"|"mean"|"median"|"min"|"max","field":F,"as":NAME}
    {"type":"bin","field":F,"step":N,"as":NAME}
  - Return transforms: [] to clear this widget's data transforms (e.g. when a filter is set to "All").
- Pure computation only: no document, window, fetch, eval, timers, or imports. It must be deterministic and fast.
- Division of labour (important): any control that filters, sorts, limits, bins or aggregates ROWS of the dataset MUST do so by returning data "transforms" — never by adding Vega-Lite "filter"/"transform" entries or params to the spec — so that the user can see and toggle those transforms. Use "spec" only for changes in how the chart looks (mark, encodings, scales, colors, titles, sizes). A widget may return both.`;

export async function generateWidget(args: {
  mode: "edit" | "requested";
  summary: DataSummary;
  sampleRows: Row[];
  spec: ChartSpec;
  context: ChartContext;
  prompt: string;
  validation?: Validation;
}): Promise<WidgetCode> {
  const step =
    args.mode === "edit"
      ? "model generate (chart_spec_2 + chart_context_1 -> widget_html_1 + widget_callback_1)"
      : "model generate (chart_context_1 + widget_prompt_1 -> requested_widget_html_1 + requested_widget_callback_1)";
  const intro =
    args.mode === "edit"
      ? "The chart was just edited according to the instruction below. Build a widget that lets the user interactively control the aspects of the chart this instruction is about (e.g. the parameter, filter, or encoding it introduced or changed)."
      : "Build the widget the user asks for, to interact with the current chart.";
  const out = await callModel<WidgetCode>({
    step,
    system: "You build small interactive control widgets for Vega-Lite charts, following a strict contract.",
    prompt: `${intro}\n\n${WIDGET_CONTRACT}\n\n${datasetBlock(args.summary, args.sampleRows)}\n\nCHART CONTEXT (chart_context):\n${JSON.stringify(args.context, null, 1)}\n\nCURRENT SPEC (chart_spec):\n${JSON.stringify(args.spec, null, 1)}${args.validation ? `\n\nSPEC VALIDATION (chart_validation):\n${JSON.stringify(args.validation)}` : ""}\n\n${args.mode === "edit" ? "EDIT INSTRUCTION (edit_prompt)" : "WIDGET REQUEST (widget_prompt)"}:\n${args.prompt}`,
    schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short widget title" },
        html: { type: "string" },
        callback: { type: "string", description: "Function body with parameters (values, spec, ctx)" },
      },
      required: ["title", "html", "callback"],
    },
  });
  if (typeof out.html !== "string" || typeof out.callback !== "string") throw new Error("Model did not return widget html and callback strings.");
  return { title: String(out.title ?? "Widget"), html: out.html, callback: out.callback };
}
