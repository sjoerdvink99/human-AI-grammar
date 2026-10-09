import type { Cell, OutputField } from '../src/types.ts';
import { CATALOG, type CatalogEntry } from './catalog.ts';
import { callModel, extractJson } from './provider.ts';

export interface EvalInputRow {
  id: string;
  inputs: Record<string, string>;
}
export interface EvalOutputRow {
  id: string;
  outputs: Record<string, Cell>;
  error?: string;
}

/** Prompt for [model evaluate]: built only from model_choice + persona_data (mapped) + input_mapping. */
export function buildEvaluatePrompt(model: CatalogEntry, rows: EvalInputRow[]): string {
  const schema = model.outputs
    .map((o) => {
      const t =
        o.type === 'enum' ? `one of ${o.values!.map((v) => JSON.stringify(v)).join(' | ')}`
        : o.type === 'number' ? 'number between 0 and 1'
        : o.type === 'list' ? `array of short strings${o.maxItems ? ` (at most ${o.maxItems})` : ''}`
        : 'string';
      return `    "${o.name}": ${t}   // ${o.description}`;
    })
    .join('\n');
  return [
    `You are simulating a deployed machine-learning model: "${model.name}" (${model.task}).`,
    model.behaviour,
    'Behave like a realistic production model of this kind, not an idealized assistant: outputs should look like what this model would really return, with realistic confidence calibration and occasional realistic failures.',
    '',
    `Model inputs: ${model.inputs.map((i) => `${i.slot} (${i.description})`).join('; ')}.`,
    '',
    'Run the model on each input record below. Respond with ONLY a JSON array, one object per record, in this form:',
    '[{ "id": "<record id>", "outputs": {',
    schema,
    '} }]',
    '',
    'Input records:',
    JSON.stringify(rows, null, 1),
  ].join('\n');
}

/** Validate one output object against the catalog output schema. */
export function validateOutputs(fields: OutputField[], raw: unknown): { outputs: Record<string, Cell>; problems: string[] } {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const outputs: Record<string, Cell> = {};
  const problems: string[] = [];
  for (const f of fields) {
    const v = obj[f.name];
    if (v === undefined || v === null) {
      outputs[f.name] = '';
      problems.push(`missing ${f.name}`);
      continue;
    }
    switch (f.type) {
      case 'number': {
        const n = Number(v);
        if (Number.isNaN(n)) {
          outputs[f.name] = '';
          problems.push(`${f.name} not a number`);
        } else outputs[f.name] = Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
        break;
      }
      case 'enum': {
        const s = String(v).trim().toLowerCase();
        const match = f.values!.find((x) => x.toLowerCase() === s);
        if (match) outputs[f.name] = match;
        else {
          outputs[f.name] = '';
          problems.push(`${f.name} "${s}" not in allowed values`);
        }
        break;
      }
      case 'list':
        outputs[f.name] = (Array.isArray(v) ? v : String(v).split(/[;,]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, f.maxItems ?? Infinity).join('; ');
        break;
      default:
        outputs[f.name] = String(v);
    }
  }
  return { outputs, problems };
}

export async function runModel(modelId: string, rows: EvalInputRow[]): Promise<EvalOutputRow[]> {
  const model = CATALOG.find((m) => m.id === modelId);
  if (!model) throw new Error(`Unknown model ${modelId}`);
  let pending = rows;
  const results = new Map<string, EvalOutputRow>();
  for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
    try {
      const text = await callModel(buildEvaluatePrompt(model, pending));
      const arr = extractJson(text);
      if (!Array.isArray(arr)) throw new Error('Model did not return an array');
      for (const item of arr as { id?: unknown; outputs?: unknown }[]) {
        const id = String(item?.id ?? '');
        if (!pending.some((r) => r.id === id)) continue;
        const { outputs, problems } = validateOutputs(model.outputs, item.outputs);
        results.set(id, { id, outputs, error: problems.length ? problems.join('; ') : undefined });
      }
    } catch (e) {
      if (attempt === 1) for (const r of pending) results.set(r.id, { id: r.id, outputs: {}, error: String((e as Error).message) });
    }
    pending = pending.filter((r) => !results.has(r.id));
  }
  return rows.map((r) => results.get(r.id) ?? { id: r.id, outputs: {}, error: 'no output returned' });
}
