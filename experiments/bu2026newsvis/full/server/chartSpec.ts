// Process 7 — [model_1 generate]~ vega_spec, [tool_3 evaluate] spec_check.
// tool_3 (chart specification execution and validation) = Vega-Lite compile + Vega parse.
import * as vl from 'vega-lite';
import * as vega from 'vega';
import { callLLM, callLLMJson, extractJson } from './llm.ts';
import type { ScriptClip, SpecCheck, Table } from '../shared/types.ts';

/** Expert examples given to the model (few-shot styling references). */
const EXPERT_EXAMPLES = [
  {
    note: 'Annual revenue as bars, latest year emphasised, minimal axes, value labels',
    spec: {
      width: 560, height: 300,
      data: { name: 'table' },
      layer: [
        { mark: { type: 'bar', cornerRadiusEnd: 4 }, encoding: { x: { field: 'year', type: 'ordinal', axis: { labelAngle: 0, title: null } }, y: { field: 'value', type: 'quantitative', axis: { grid: false, title: 'USD bn' } }, color: { condition: { test: 'datum.year == 2024', value: '#0f766e' }, value: '#99d5c9' } } },
        { mark: { type: 'text', dy: -8, fontWeight: 'bold' }, encoding: { x: { field: 'year', type: 'ordinal' }, y: { field: 'value', type: 'quantitative' }, text: { field: 'value', type: 'quantitative', format: '.1f' } } },
      ],
      config: { view: { stroke: null }, font: 'Helvetica', axis: { domainColor: '#888' } },
    },
  },
  {
    note: 'Trend of a margin as a line with points, area under it in a soft tint',
    spec: {
      width: 560, height: 300,
      data: { name: 'table' },
      layer: [
        { mark: { type: 'area', opacity: 0.15, color: '#b45309' }, encoding: { x: { field: 'year', type: 'ordinal' }, y: { field: 'value', type: 'quantitative' } } },
        { mark: { type: 'line', point: true, strokeWidth: 3, color: '#b45309' }, encoding: { x: { field: 'year', type: 'ordinal', axis: { labelAngle: 0 } }, y: { field: 'value', type: 'quantitative', scale: { zero: false } } } },
      ],
      config: { view: { stroke: null } },
    },
  },
];

export interface SpecResult {
  spec: any;
  check: SpecCheck;
}

/** [tool_3 evaluate]: compile + parse; also checks that encoded fields exist in chart_data. */
export function validateSpec(spec: any, table: Table): SpecCheck {
  const errors: string[] = [];
  try {
    const fields = new Set<string>();
    JSON.stringify(spec, (k, v) => {
      if (k === 'field' && typeof v === 'string') fields.add(v);
      return v;
    });
    for (const f of fields) if (!table.columns.includes(f)) errors.push(`field "${f}" is not a column of chart_data`);
    const compiled = vl.compile(withData(spec, table)).spec;
    vega.parse(compiled);
  } catch (e) {
    errors.push((e as Error).message);
  }
  return { status: errors.length ? 'invalid' : 'valid', errors };
}

export function withData(spec: any, table: Table): any {
  const s = structuredClone(spec);
  s.$schema = 'https://vega.github.io/schema/vega-lite/v5.json';
  s.data = { values: table.rows };
  return s;
}

/** Deterministic template used when the model's spec cannot be repaired. */
export function templateSpec(table: Table, title: string): any {
  const [x, ...rest] = table.columns;
  const y = rest.find((c) => table.rows.some((r) => typeof r[c] === 'number')) ?? rest[0];
  return {
    title,
    width: 560,
    height: 300,
    data: { name: 'table' },
    mark: { type: 'bar', cornerRadiusEnd: 3, color: '#2563eb' },
    encoding: {
      x: { field: x, type: 'ordinal', axis: { labelAngle: 0 } },
      y: { field: y, type: 'quantitative' },
    },
    config: { view: { stroke: null } },
  };
}

function describeTable(table: Table): string {
  return `columns: ${table.columns.join(', ')}\nrows (first 30):\n${table.rows
    .slice(0, 30)
    .map((r) => JSON.stringify(r))
    .join('\n')}`;
}

/** [model_1 generate]~ then [tool_3 evaluate]; repairs once with the validator's errors, else falls back to a template. */
export async function generateChartSpec(table: Table, metaphor: string, clip: ScriptClip): Promise<SpecResult> {
  const prompt = `Write a styled Vega-Lite v5 specification that presents this financial evidence for a data video.
Style the chart so it echoes the story's visual metaphor (colour, mark shape, emphasis) while staying accurate and readable.
Use "data": {"name": "table"} — the data is injected later. Use only these field names. width 560, height 300.
Do not use interactive selections/params. Use mark types bar, line, area, point, rule or text.

Clip: ${clip.heading} — ${clip.caption}
Visual metaphor: ${metaphor}
Chart data ${describeTable(table)}

Expert examples:
${EXPERT_EXAMPLES.map((e) => `// ${e.note}\n${JSON.stringify(e.spec)}`).join('\n')}

Return the Vega-Lite JSON object only.`;
  const system = 'You are an expert visualization designer for financial journalism. Respond with a single JSON value only.';
  let spec: any;
  try {
    spec = await callLLMJson(prompt, (v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('expected a Vega-Lite object');
      return v;
    }, { system });
  } catch {
    return { spec: templateSpec(table, clip.heading), check: { status: 'fallback', errors: ['model output was not JSON'] } };
  }
  const check = validateSpec(spec, table);
  if (check.status === 'valid') return { spec, check };

  // repair once
  try {
    const repaired = extractJson(
      await callLLM(
        `${prompt}\n\nThis spec failed validation:\n${JSON.stringify(spec)}\nErrors:\n${check.errors.join('\n')}\nReturn a corrected spec.`,
        { system },
      ),
    );
    const c2 = validateSpec(repaired, table);
    if (c2.status === 'valid') return { spec: repaired, check: { status: 'repaired', errors: check.errors } };
  } catch {
    /* fall through to template */
  }
  return { spec: templateSpec(table, clip.heading), check: { status: 'fallback', errors: check.errors } };
}
