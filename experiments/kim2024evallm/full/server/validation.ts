// Process 9: Create a validation set and validate the evaluator.
import type { DatasetInput, Output, ValidationSample } from '../shared/types';
import { evaluateAll } from './pipeline';
import { validationAccuracy } from '../shared/stats';
import { getWorkspace, save } from './store';

/** human select: samples are (run, input) pairs with both outputs. */
export function setValidationSamples(selection: { runId: string; inputId: string }[]) {
  const ws = getWorkspace();
  const samples: ValidationSample[] = [];
  for (const { runId, inputId } of selection) {
    const run = ws.runs.find((r) => r.id === runId);
    const input = run?.inputs.find((i) => i.id === inputId);
    const a = run?.outputs.find((o) => o.inputId === inputId && o.promptId === 'A');
    const b = run?.outputs.find((o) => o.inputId === inputId && o.promptId === 'B');
    if (!input || !a?.text || !b?.text) continue;
    const id = `${runId}:${inputId}`;
    if (samples.some((s) => s.id === id)) continue;
    samples.push({ id, input: input.text, outputA: a.text, outputB: b.text });
  }
  const keep = new Set(samples.map((s) => s.id));
  ws.validation.samples = samples;
  ws.validation.groundTruth = Object.fromEntries(Object.entries(ws.validation.groundTruth).filter(([k]) => keep.has(k)));
  ws.validation.evaluations = [];
  ws.validation.accuracy = [];
  save();
}

/** tool_1 compose → model_2 evaluate~ → tool_1 evaluate */
export function startValidation() {
  const ws = getWorkspace();
  const v = ws.validation;
  const criteria = ws.criteria.filter((c) => c.name.trim() && c.description.trim());
  const annotated = v.samples.filter((s) => Object.keys(v.groundTruth[s.id] ?? {}).length > 0);
  if (!annotated.length) throw new Error('Annotate at least one validation sample first.');
  if (v.status === 'running') throw new Error('Validation already running.');
  v.status = 'running';
  v.error = undefined;
  v.evaluations = [];
  v.accuracy = [];
  save();

  const inputs: DatasetInput[] = annotated.map((s) => ({ id: s.id, text: s.input }));
  const outputs: Output[] = annotated.flatMap((s) => [
    { inputId: s.id, promptId: 'A' as const, text: s.outputA },
    { inputId: s.id, promptId: 'B' as const, text: s.outputB },
  ]);
  const errors: string[] = [];
  void evaluateAll({
    model: ws.evaluationSettings.evaluatorModel,
    task: ws.task,
    inputs,
    outputs,
    criteria,
    trials: 1,
    sink: v.evaluations,
    errors,
    onProgress: save,
  }).then(() => {
    v.accuracy = validationAccuracy(criteria, v.groundTruth, v.evaluations);
    v.status = errors.length && !v.evaluations.length ? 'error' : 'done';
    v.error = errors[0];
    save();
  });
}
