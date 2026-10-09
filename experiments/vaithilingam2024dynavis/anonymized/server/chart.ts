import type { DataSummary, Dataset, StepTrace } from '../shared/types.js';
import { errorsToText, validateSpec } from './tools/validate.js';
import { generateSpec, regenerateSpec, repairSpec } from './steps.js';

/**
 * Process 2: r3 -> [model generate]~ -> r4_1 -> [tool_2 evaluate] -> r5_1   (tool_4 translate happens in the browser)
 * Process 6 (when r5_1 is invalid): [tool_2 extract] -> r17 -> [model modify]~ -> r18 -> [tool_2 evaluate] -> r19
 * Process 7 (when r19 is invalid): [model generate]~ -> r20 -> [tool_2 evaluate] -> r21
 */
export async function runChartProcess(dataset: Dataset, summary: DataSummary, query: string) {
  if (!query?.trim()) throw new Error('Empty request');
  const trace: StepTrace[] = [];
  const spec = await generateSpec(dataset, summary, query); // r4_1
  trace.push({ process: 2, step: 'model generate → spec (r4)', ok: true });
  const validation = validateSpec(spec, dataset.columns); // r5_1
  trace.push({ process: 2, step: 'tool_2 evaluate → validation (r5)', ok: validation.valid, detail: validation.errors.join('; ') });
  const result: Record<string, unknown> = { spec, validation, trace };
  if (validation.valid) return { ...result, finalSpec: spec, finalValidation: validation };

  const errorText = errorsToText(validation); // r17
  trace.push({ process: 6, step: 'tool_2 extract → error text (r17)', ok: true });
  const repaired = await repairSpec(summary, query, spec, errorText); // r18
  trace.push({ process: 6, step: 'model modify → repaired spec (r18)', ok: true });
  const repairedValidation = validateSpec(repaired, dataset.columns); // r19
  trace.push({ process: 6, step: 'tool_2 evaluate → validation (r19)', ok: repairedValidation.valid, detail: repairedValidation.errors.join('; ') });
  result.repair = { errorText, spec: repaired, validation: repairedValidation };
  if (repairedValidation.valid) return { ...result, finalSpec: repaired, finalValidation: repairedValidation };

  const regenerated = await regenerateSpec(summary, query, repaired, repairedValidation); // r20
  trace.push({ process: 7, step: 'model generate → new spec (r20)', ok: true });
  const regeneratedValidation = validateSpec(regenerated, dataset.columns); // r21
  trace.push({ process: 7, step: 'tool_2 evaluate → validation (r21)', ok: regeneratedValidation.valid, detail: regeneratedValidation.errors.join('; ') });
  result.regenerate = { spec: regenerated, validation: regeneratedValidation };
  return { ...result, finalSpec: regenerated, finalValidation: regeneratedValidation };
}
