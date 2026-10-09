// Processes 3 and 4: deploy an evaluator spec (r3 / r18) on a table (r31 / r34).
import { callModel, mapChunks } from './llm.mjs';
import { validateSpec, labelSpace } from './pipeline.mjs';

export const MAX_ROWS = 200;

// [tool translate]  r3 + r31 -> r32 (artifact record): a self-contained, executable evaluator.
export function translateEvaluator({ mode, spec, table, textColumn, model = 'haiku' }) {
  const s = validateSpec(mode, spec);
  if (!table?.columns?.includes(textColumn)) throw new Error(`column "${textColumn}" not in table`);
  const labels = labelSpace(mode, s);
  const rubric = mode === 'categorical'
    ? s.categories.map((c) => `- ${c.name}${c.definition ? `: ${c.definition}` : ''}`).join('\n')
    : `integer ${s.scale.min}-${s.scale.max}` + (s.anchors.length ? '\n' + s.anchors.map((a) => `- ${a.value}: ${a.description}`).join('\n') : '');
  const slug = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'evaluator';
  return {
    format: 'system-x/compiled-evaluator@1',
    mode,
    name: s.name,
    model,
    input_column: textColumn,
    output_columns: { label: `${slug}_label`, rationale: `${slug}_rationale` },
    labels,
    system: 'You are a careful evaluator. Apply the criterion exactly as defined.',
    template: `Criterion: ${s.criterion}\n${mode === 'categorical' ? 'Categories' : 'Scale'}:\n${rubric}${s.guidelines ? `\nGuidelines: ${s.guidelines}` : ''}\n\nText:\n"""\n{{text}}\n"""`,
    output_schema: { id: 'string', label: `one of ${JSON.stringify(labels)}`, rationale: 'string' },
    rows: Math.min(table.rows.length, MAX_ROWS),
  };
}

// [tool execute]  r32 + r31 -> r33 (evaluation tabular)
// Deterministic batch runner: fills the template per row, sends it through the provider,
// parses and validates the output against the compiled label set.
export async function executeEvaluator(compiled, table) {
  const rows = table.rows.slice(0, compiled.rows);
  const tasks = rows.map((r, i) => ({ id: String(i), text: String(r[compiled.input_column] ?? '') }));
  const allowed = new Map(compiled.labels.map((l) => [l.toLowerCase(), l]));
  const results = await mapChunks(tasks, 8, 3, async (chunk) => {
    const prompt = chunk.map((t) => `### id=${t.id}\n${compiled.template.replace('{{text}}', t.text)}`).join('\n\n') +
      `\n\nEvaluate each text independently. Return ONLY a JSON array: [{"id": "<id>", "label": <one of ${JSON.stringify(compiled.labels)}>, "rationale": "<one sentence>"}].`;
    return callModel({
      system: compiled.system, prompt, model: compiled.model,
      validate: (v) => {
        const arr = Array.isArray(v) ? v : v.results;
        if (!Array.isArray(arr)) throw new Error('expected array');
        const m = new Map(arr.map((x) => [String(x.id), x]));
        return chunk.map((t) => {
          const x = m.get(t.id);
          if (!x) throw new Error(`missing id ${t.id}`);
          const label = allowed.get(String(x.label).trim().toLowerCase());
          if (!label) throw new Error(`label "${x.label}" not allowed`);
          return { id: t.id, label, rationale: String(x.rationale ?? '') };
        });
      },
    });
  });
  const { label, rationale } = compiled.output_columns;
  return {
    columns: [...table.columns, label, rationale],
    rows: rows.map((r, i) => ({ ...r, [label]: results[i].label, [rationale]: results[i].rationale })),
    summary: Object.fromEntries(compiled.labels.map((l) => [l, results.filter((x) => x.label === l).length])),
  };
}
