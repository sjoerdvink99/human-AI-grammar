// [model ...] steps. One prompt per operation, built only from the representations in the preceding state.
import { callModelJson } from './model.js';
import type { ChartSpec, DataSummary, Dataset, EditContext, Validation } from '../shared/types.js';

const VL_RULES = `Rules for the specification:
- Vega-Lite v6 JSON. Use "$schema": "https://vega.github.io/schema/vega-lite/v6.json".
- Do NOT include "data"; the dataset is attached at render time.
- Only reference fields that exist in the data summary (exact spelling), or fields you create with transforms ("as").
- Give every encoding an explicit "type". Include a short "title".
- Do not set "width"/"height" unless the request asks for a size.
- Date-only values (e.g. "2024-01-01") are parsed as UTC: use UTC time units (e.g. "utcyearmonth") or "scale": {"type": "utc"} for temporal encodings.`;

function sampleRows(data: Dataset, n = 5) {
  return data.rows.slice(0, n);
}

function summaryText(s: DataSummary) {
  return JSON.stringify(
    {
      name: s.name,
      rowCount: s.rowCount,
      description: s.datasetDescription,
      fields: s.fields.map((f) => ({
        name: f.name, type: f.type, dtype: f.dtype, unique: f.unique, missing: f.missing,
        min: f.min, max: f.max, mean: f.mean, samples: f.samples.slice(0, 3),
        description: f.description, semanticType: f.semanticType,
      })),
    },
    null,
    1,
  );
}

const specCheck = (v: { spec?: unknown }) =>
  v && v.spec && typeof v.spec === 'object' && !Array.isArray(v.spec) ? null : 'missing "spec" object';

function stripData(spec: ChartSpec): ChartSpec {
  const { data: _d, ...rest } = spec as Record<string, unknown>;
  return rest;
}

/** Process 1 — [model expand]~ : r1 + r2_1 -> r2_2 */
export async function expandSummary(data: Dataset, profile: DataSummary): Promise<DataSummary> {
  const res = await callModelJson<{ datasetDescription: string; fields: { name: string; description: string; semanticType: string }[] }>(
    {
      role: 'expand-summary',
      system: 'You are a data analyst who documents datasets. Reply with JSON only.',
      prompt: `Here is an automatically computed profile of a dataset and a few sample rows.

PROFILE:
${summaryText(profile)}

SAMPLE ROWS:
${JSON.stringify(sampleRows(data))}

Enrich the profile. Reply with JSON:
{"datasetDescription": "<one or two sentences on what the dataset is about>",
 "fields": [{"name": "<exact field name>", "description": "<what the field means>", "semanticType": "<e.g. year, country, price, category, identifier, percentage, date, count>"}]}
Include every field exactly once, using the exact field names.`,
    },
    (v) => (Array.isArray(v?.fields) ? null : 'missing "fields" list'),
  );
  const byName = new Map(res.fields.map((f) => [f.name, f]));
  return {
    ...profile,
    enriched: true,
    datasetDescription: String(res.datasetDescription ?? ''),
    fields: profile.fields.map((f) => ({
      ...f,
      description: byName.get(f.name)?.description,
      semanticType: byName.get(f.name)?.semanticType,
    })),
  };
}

/** Process 2 — [model generate]~ : r1 + r2_2 + r3 -> r4_1 */
export async function generateSpec(data: Dataset, summary: DataSummary, query: string): Promise<ChartSpec> {
  const res = await callModelJson<{ spec: ChartSpec }>(
    {
      role: 'generate-spec',
      system: 'You write Vega-Lite chart specifications. Reply with JSON only.',
      prompt: `DATA SUMMARY:
${summaryText(summary)}

SAMPLE ROWS:
${JSON.stringify(sampleRows(data, 3))}

REQUEST: ${query}

${VL_RULES}

Reply with JSON: {"spec": { ...Vega-Lite spec... }}`,
    },
    specCheck,
  );
  return stripData(res.spec);
}

/** Process 6 — [model modify]~ : r2_2 + r3 + r4_1 + r17 -> r18 */
export async function repairSpec(summary: DataSummary, query: string, spec: ChartSpec, errorText: string): Promise<ChartSpec> {
  const res = await callModelJson<{ spec: ChartSpec }>(
    {
      role: 'repair-spec',
      system: 'You fix broken Vega-Lite specifications. Reply with JSON only.',
      prompt: `A Vega-Lite specification written for the request below failed validation.

DATA SUMMARY:
${summaryText(summary)}

REQUEST: ${query}

SPECIFICATION:
${JSON.stringify(spec, null, 1)}

VALIDATION ERRORS:
${errorText}

Fix the errors with the smallest change that still answers the request.
${VL_RULES}

Reply with JSON: {"spec": { ...fixed spec... }}`,
    },
    specCheck,
  );
  return stripData(res.spec);
}

/** Process 7 — [model generate]~ : r2_2 + r3 + r18 + r19 -> r20 */
export async function regenerateSpec(summary: DataSummary, query: string, failedSpec: ChartSpec, failed: Validation): Promise<ChartSpec> {
  const res = await callModelJson<{ spec: ChartSpec }>(
    {
      role: 'regenerate-spec',
      system: 'You write simple, robust Vega-Lite chart specifications. Reply with JSON only.',
      prompt: `Two attempts to write a chart for this request failed. Write a new specification from scratch.
Prefer the simplest chart that answers the request (a single view, no layers or exotic transforms).

DATA SUMMARY:
${summaryText(summary)}

REQUEST: ${query}

LAST FAILED ATTEMPT (do not repeat its mistakes):
${JSON.stringify(failedSpec, null, 1)}

ITS ERRORS:
${failed.errors.join('\n')}

${VL_RULES}

Reply with JSON: {"spec": { ...Vega-Lite spec... }}`,
    },
    specCheck,
  );
  return stripData(res.spec);
}

/** Process 4 — [model modify]~ : r1 + r2_2 + r4_1 + r9 + r8 -> r4_2 */
export async function modifySpec(summary: DataSummary, spec: ChartSpec, context: EditContext, instruction: string): Promise<ChartSpec> {
  const res = await callModelJson<{ spec: ChartSpec }>(
    {
      role: 'modify-spec',
      system: 'You edit Vega-Lite chart specifications according to user instructions. Reply with JSON only.',
      prompt: `CURRENT SPECIFICATION:
${JSON.stringify(spec, null, 1)}

EDIT CONTEXT (fields and spec parts relevant to the instruction):
${JSON.stringify(context, null, 1)}

DATA SUMMARY:
${summaryText(summary)}

EDIT INSTRUCTION: ${instruction}

Apply the instruction to the current specification. Keep everything the instruction does not mention unchanged.
${VL_RULES}

Reply with JSON: {"spec": { ...edited spec... }}`,
    },
    specCheck,
  );
  return stripData(res.spec);
}

const WIDGET_CONTRACT = `Write a small set of interactive widgets (1 to 5) and one JavaScript handler.

Widget declarations (JSON list), each one of:
 {"id": "snake_case", "type": "slider", "label": "...", "min": n, "max": n, "step": n, "default": n}
 {"id": "...", "type": "select", "label": "...", "options": [...], "default": ...}
 {"id": "...", "type": "color", "label": "...", "default": "#rrggbb"}
 {"id": "...", "type": "checkbox", "label": "...", "default": true|false}
 {"id": "...", "type": "text", "label": "...", "default": "..."}
Defaults must equal the current state of the chart, so that touching nothing changes nothing.

Handler (JavaScript source string), exactly this signature:
 function handler(spec, values, data, changed) { ...; return { spec: spec, transforms: [...] }; }
 - spec: a deep copy of the current Vega-Lite spec; modify and return it.
 - values: object mapping every widget id to its current value.
 - data: { columns: string[], rows: object[] } (read only).
 - changed: the id of the widget the user just changed.
 - Visual changes (colors, sizes, sorting of axes, mark type, labels, scales, encodings) go into "spec".
 - Changes to WHICH DATA is shown (filtering rows, top-N, aggregation, derived fields, binning) go into "transforms":
   a list of Vega-Lite transform objects implied by the CHANGED widget only, reflecting its current value
   (return [] when that widget's value means "no filter"). Omit "transforms" when the changed widget is purely visual.
   Transforms are applied to the data before rendering; do not also put them into spec.transform.
 - Use only plain JavaScript (no require, import, fetch, timers, eval, globalThis).`;

interface RawWidgets { widgets: unknown; handler: string }
const widgetCheck = (v: RawWidgets) =>
  Array.isArray(v?.widgets) && typeof v?.handler === 'string' ? null : 'need {"widgets": [...], "handler": "..."}';

/** Process 4 — [model generate]~ : r1 + r2_2 + r4_2 + r9 + r8 + r5_2 -> r10_1 + r11_1 */
export async function generateWidgetsAfterEdit(
  summary: DataSummary, spec: ChartSpec, context: EditContext, instruction: string, validation: Validation,
): Promise<RawWidgets> {
  return callModelJson<RawWidgets>(
    {
      role: 'generate-widgets-edit',
      system: 'You design small control panels that let people fine-tune a chart they just edited. Reply with JSON only.',
      prompt: `The user just edited a chart with this instruction: "${instruction}".
Create widgets that let the user fine-tune the aspects of the chart that this edit touched (and closely related ones).

EDITED SPECIFICATION:
${JSON.stringify(spec, null, 1)}

VALIDATION OF THE EDITED SPECIFICATION:
${JSON.stringify(validation)}

EDIT CONTEXT:
${JSON.stringify(context, null, 1)}

DATA SUMMARY:
${summaryText(summary)}

${WIDGET_CONTRACT}

Reply with JSON: {"widgets": [...], "handler": "function handler(spec, values, data, changed) { ... }"}`,
    },
    widgetCheck,
  );
}

/** Process 5 — [model generate]~ : r1 + r2_2 + r4_1 + r6_1 + r9 + r13 -> r14_1 + r15_1 */
export async function generateWidgetsOnRequest(
  summary: DataSummary, spec: ChartSpec, context: EditContext, request: string,
): Promise<RawWidgets> {
  return callModelJson<RawWidgets>(
    {
      role: 'generate-widgets-request',
      system: 'You design small control panels for exploring a chart. Reply with JSON only.',
      prompt: `The user asks for controls for the chart: "${request}".
Do not change the chart now; create widgets that let the user make these changes themselves.

CURRENT SPECIFICATION:
${JSON.stringify(spec, null, 1)}

EDIT CONTEXT:
${JSON.stringify(context, null, 1)}

DATA SUMMARY:
${summaryText(summary)}

${WIDGET_CONTRACT}

Reply with JSON: {"widgets": [...], "handler": "function handler(spec, values, data, changed) { ... }"}`,
    },
    widgetCheck,
  );
}
