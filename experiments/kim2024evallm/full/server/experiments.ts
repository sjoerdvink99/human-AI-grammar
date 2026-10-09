// Processes 10 (large-scale experiment) and 11 (compare alternative evaluators).
import type { Experiment, ExperimentSettings } from '../shared/types';
import { evaluateAll, generateAll } from './pipeline';
import { diverseSample } from './sampling';
import { aggregateComparisons, interRater, performanceOverview, testRetestReliability } from '../shared/stats';
import { getWorkspace, newId, save } from './store';

export function startExperiment(raw: ExperimentSettings): Experiment {
  const ws = getWorkspace();
  if (ws.dataset.status !== 'ready') throw new Error('Upload a dataset and wait for clustering to finish.');
  const criteria = ws.criteria.filter((c) => c.name.trim() && c.description.trim());
  if (!criteria.length) throw new Error('Define at least one criterion.');
  const settings: ExperimentSettings = {
    sampleCount: Math.max(1, Math.min(ws.dataset.inputs.length, Math.round(raw.sampleCount))),
    trials: Math.max(1, Math.min(10, Math.round(raw.trials))),
    generatorModel: raw.generatorModel || 'haiku',
    evaluatorModel: raw.evaluatorModel || 'sonnet',
    alternativeEvaluatorModel: raw.alternativeEvaluatorModel?.trim() ?? '',
  };
  // tool_1 select — diverse sampling over input_clusters
  const inputs = diverseSample(ws.dataset.inputs, ws.dataset.clusters, settings.sampleCount);
  const evalCalls = inputs.length * settings.trials * (settings.alternativeEvaluatorModel ? 2 : 1);
  const exp: Experiment = {
    id: newId('exp'),
    createdAt: new Date().toISOString(),
    status: 'running',
    progress: { done: 0, total: inputs.length * 2 + evalCalls, phase: 'Generating outputs' },
    task: ws.task,
    settings,
    criteria: structuredClone(criteria),
    promptTemplates: structuredClone(ws.promptTemplates),
    inputs,
    outputs: [],
    evaluations: [],
    comparisons: [],
    performance: [],
    testRetest: [],
    alternativeEvaluations: [],
    interRaterComparisons: [],
    interRaterReliability: [],
  };
  ws.experiments.push(exp);
  save();
  void execute(exp);
  return exp;
}

async function execute(exp: Experiment) {
  const tick = () => {
    exp.progress.done++;
    save();
  };
  try {
    const s = exp.settings;
    await generateAll({ model: s.generatorModel, inputs: exp.inputs, templates: exp.promptTemplates, outputs: exp.outputs, onProgress: tick });
    exp.progress.phase = 'Evaluating';
    const errors: string[] = [];
    const common = { task: exp.task, inputs: exp.inputs, outputs: exp.outputs, criteria: exp.criteria, trials: s.trials, errors, onProgress: tick };
    await Promise.all([
      evaluateAll({ ...common, model: s.evaluatorModel, sink: exp.evaluations }),
      // Process 11: model_4 evaluates the same outputs, criteria and number of trials.
      s.alternativeEvaluatorModel
        ? evaluateAll({ ...common, model: s.alternativeEvaluatorModel, sink: exp.alternativeEvaluations })
        : Promise.resolve(),
    ]);
    if (!exp.evaluations.length) throw new Error(errors[0] ?? 'No evaluations produced');
    // tool_1 evaluate
    exp.comparisons = aggregateComparisons(exp.evaluations);
    exp.performance = performanceOverview(exp.criteria, exp.comparisons);
    exp.testRetest = testRetestReliability(exp.criteria, exp.evaluations, exp.comparisons);
    if (s.alternativeEvaluatorModel) {
      const ir = interRater(exp.criteria, exp.evaluations, exp.alternativeEvaluations);
      exp.interRaterComparisons = ir.comparisons;
      exp.interRaterReliability = ir.reliability;
    }
    if (errors.length) exp.error = `${errors.length} evaluation call(s) failed: ${errors[0]}`;
    exp.status = 'done';
    exp.progress.phase = 'Done';
  } catch (err) {
    exp.status = 'error';
    exp.error = (err as Error).message;
  }
  save();
}
