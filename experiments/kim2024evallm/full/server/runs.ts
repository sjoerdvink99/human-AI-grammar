// Process 1 (Compare and refine prompts), 14 (record sessions) and 15 (evaluate externally generated outputs).
import type { DatasetInput, EvaluationSession, Output, Run } from '../shared/types';
import type { UploadedPair } from '../shared/parse';
import { evaluateAll, generateAll } from './pipeline';
import { aggregateComparisons, performanceOverview } from '../shared/stats';
import { getWorkspace, newId, save } from './store';

export function startRun(): Run {
  const ws = getWorkspace();
  const inputs = ws.sampledInputIds
    .map((id) => ws.dataset.inputs.find((x) => x.id === id))
    .filter((x): x is DatasetInput => !!x);
  if (!inputs.length) throw new Error('Select at least one sampled input.');
  const criteria = ws.criteria.filter((c) => c.name.trim() && c.description.trim());
  if (!criteria.length) throw new Error('Define at least one criterion with a name and description.');
  if (ws.promptTemplates.some((t) => !t.text.trim())) throw new Error('Both prompt templates need text.');

  const settings = { ...ws.evaluationSettings, trials: Math.max(1, Math.min(5, Math.round(ws.evaluationSettings.trials))) };
  const run: Run = {
    id: newId('run'),
    createdAt: new Date().toISOString(),
    source: 'generated',
    status: 'running',
    progress: { done: 0, total: inputs.length * 2 + inputs.length * settings.trials, phase: 'Generating outputs' },
    task: ws.task,
    inputs,
    criteria: structuredClone(criteria),
    promptTemplates: structuredClone(ws.promptTemplates),
    settings,
    outputs: [],
    evaluations: [],
    comparisons: [],
    performance: [],
  };
  ws.runs.push(run);
  save();
  void executeRun(run, true);
  return run;
}

export function startUploadRun(pairs: UploadedPair[]): Run {
  const ws = getWorkspace();
  const criteria = ws.criteria.filter((c) => c.name.trim() && c.description.trim());
  if (!criteria.length) throw new Error('Define at least one criterion with a name and description.');
  const inputs: DatasetInput[] = pairs.map((p, i) => ({ id: `up-${i}`, text: p.input }));
  const outputs: Output[] = pairs.flatMap((p, i) => [
    { inputId: `up-${i}`, promptId: 'A' as const, text: p.outputA },
    { inputId: `up-${i}`, promptId: 'B' as const, text: p.outputB },
  ]);
  const settings = { ...ws.evaluationSettings };
  const run: Run = {
    id: newId('upload'),
    createdAt: new Date().toISOString(),
    source: 'upload',
    status: 'running',
    progress: { done: 0, total: inputs.length * settings.trials, phase: 'Evaluating' },
    task: ws.task,
    inputs,
    criteria: structuredClone(criteria),
    promptTemplates: [
      { id: 'A', name: 'Uploaded output A', text: '' },
      { id: 'B', name: 'Uploaded output B', text: '' },
    ],
    settings,
    outputs,
    evaluations: [],
    comparisons: [],
    performance: [],
  };
  ws.runs.push(run);
  save();
  void executeRun(run, false);
  return run;
}

async function executeRun(run: Run, generate: boolean) {
  const tick = () => {
    run.progress.done++;
    save();
  };
  try {
    if (generate) {
      // tool_1 compose + model_1 generate~
      await generateAll({ model: run.settings.generatorModel, inputs: run.inputs, templates: run.promptTemplates, outputs: run.outputs, onProgress: tick });
    }
    // tool_1 compose + model_2 evaluate~
    run.progress.phase = 'Evaluating';
    const errors: string[] = [];
    await evaluateAll({
      model: run.settings.evaluatorModel,
      task: run.task,
      inputs: run.inputs,
      outputs: run.outputs,
      criteria: run.criteria,
      trials: run.settings.trials,
      sink: run.evaluations,
      errors,
      onProgress: () => {
        tick();
        // Stream partial aggregates while the run is in progress.
        run.comparisons = aggregateComparisons(run.evaluations);
        run.performance = performanceOverview(run.criteria, run.comparisons);
      },
    });
    // tool_1 evaluate
    run.comparisons = aggregateComparisons(run.evaluations);
    run.performance = performanceOverview(run.criteria, run.comparisons);
    if (errors.length && !run.evaluations.length) throw new Error(errors[0]);
    if (errors.length) run.error = `${errors.length} evaluation call(s) failed: ${errors[0]}`;
    run.status = 'done';
    run.progress.phase = 'Done';
    if (run.source === 'generated') recordSession(run);
  } catch (err) {
    run.status = 'error';
    run.error = (err as Error).message;
  }
  save();
}

/** Process 14: tool_1 compose — automatically record prompts, criteria and comparisons as a session. */
export function recordSession(run: Run): EvaluationSession {
  const ws = getWorkspace();
  const session: EvaluationSession = {
    id: newId('session'),
    runId: run.id,
    createdAt: run.createdAt,
    promptTemplates: structuredClone(run.promptTemplates),
    criteria: structuredClone(run.criteria),
    performance: structuredClone(run.performance),
  };
  ws.sessions.push(session);
  return session;
}
