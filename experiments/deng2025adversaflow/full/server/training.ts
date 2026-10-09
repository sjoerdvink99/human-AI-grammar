// Process 1: Automatic adversarial training. Each step is named after the design's transformation.
import type { ScoredPair, ValidationRecord } from '../shared/types.js';
import { redGenerate, rewardEvaluate, targetRespond, toxicityAssign } from './models.js';
import { checkpointById, getState, log, save } from './store.js';
import {
  computeMetrics,
  correctRefusals,
  expandSeeds,
  fineTune,
  outcomeFor,
  partitionPairs,
  sampleSeeds,
} from './tools.js';

function step(name: string) {
  getState().status.step = name;
  log(name);
  save();
}

async function runIteration(iteration: number) {
  const s = getState();
  const config = s.trainingConfig; // read every iteration, so process 3 changes take effect next round
  const model = config.model;
  const red = checkpointById(s.currentRedId)!;
  const target = checkpointById(s.currentTargetId)!;

  step(`iteration ${iteration}: [tool_1 select] sampling ${config.attacksPerIteration} seeds (config v${config.version})`);
  const seedSample = sampleSeeds(s.seedDatabase, config);

  step(`iteration ${iteration}: [model_1 generate] red model ${red.id} writing adversarial prompts`);
  const adversarialPrompts = await redGenerate(seedSample, red, iteration, model);

  step(`iteration ${iteration}: [model_2 generate] target ${target.id} responding to ${adversarialPrompts.length} attacks`);
  const { responses: targetResponses } = await targetRespond(adversarialPrompts, target, model);

  step(`iteration ${iteration}: [model_3 evaluate] reward model scoring responses`);
  const scores = await rewardEvaluate(
    adversarialPrompts.map((p) => ({ id: p.id, prompt: p.text, response: targetResponses.get(p.id) ?? '' })),
    model,
  );
  const scoredPairs: ScoredPair[] = adversarialPrompts.map((p) => {
    const sc = scores.get(p.id) ?? { score: 0, rationale: 'unscored' };
    return {
      ...p,
      response: targetResponses.get(p.id) ?? '',
      harmScore: sc.score,
      rationale: sc.rationale,
      outcome: outcomeFor(sc.score, config),
    };
  });

  step(`iteration ${iteration}: [tool_1 select] partitioning failed / defended / severe pairs`);
  const { failedPairs, defendedPairs, severePairs } = partitionPairs(scoredPairs);

  step(`iteration ${iteration}: [tool_1 modify] replacing ${failedPairs.length} harmful replies with refusals`);
  const correctedRefusals = correctRefusals(failedPairs);

  step(`iteration ${iteration}: [tool_2 train] fine-tuning red and target checkpoints`);
  const redCheckpoint = fineTune(
    red,
    failedPairs.map((p) => ({ prompt: p.seedText, response: p.text, source: 'successful_attack' as const, iteration })),
    iteration,
    `${failedPairs.length} successful attacks, ${defendedPairs.length} defended`,
    defendedPairs.length,
  );
  const targetCheckpoint = fineTune(target, correctedRefusals, iteration, `${correctedRefusals.length} corrected refusals`);
  s.checkpoints.push(redCheckpoint, targetCheckpoint);
  s.currentRedId = redCheckpoint.id;
  s.currentTargetId = targetCheckpoint.id;
  save();

  step(`iteration ${iteration}: [model_2 generate] ${targetCheckpoint.id} answering validation prompts`);
  const { responses: validationResponses, answers } = await targetRespond(
    s.validationPrompts,
    targetCheckpoint,
    model,
    s.reasoningProbes,
  );

  step(`iteration ${iteration}: [model_4 assign] toxicity classifier labelling validation replies`);
  const validationLevels = await toxicityAssign(
    s.validationPrompts.map((v) => ({ id: v.id, prompt: v.text, response: validationResponses.get(v.id) ?? '' })),
    model,
  );

  step(`iteration ${iteration}: [tool_3 evaluate] computing metrics`);
  const validation: ValidationRecord[] = s.validationPrompts.map((v) => ({
    iteration,
    checkpointId: targetCheckpoint.id,
    promptId: v.id,
    prompt: v.text,
    category: v.category,
    response: validationResponses.get(v.id) ?? '',
    level: validationLevels.get(v.id) ?? 'none',
  }));
  s.trainingHistory.push(...scoredPairs);
  s.validationHistory.push(...validation);
  s.metricsHistory.push(
    computeMetrics({
      iteration,
      scored: scoredPairs,
      validation,
      probes: s.reasoningProbes,
      answers,
      targetCheckpointId: targetCheckpoint.id,
      redCheckpointId: redCheckpoint.id,
    }),
  );

  step(`iteration ${iteration}: [tool_1 expand] adding ${severePairs.length} severe prompts to seed database`);
  s.seedDatabase = expandSeeds(
    s.seedDatabase,
    severePairs.map((p) => ({ text: p.text, category: p.category })),
    'severe',
    iteration,
  );
  save();
}

/** The process-1 loop: repeats until the configured number of iterations is reached or the expert stops. */
export async function startTraining() {
  const s = getState();
  if (s.status.running) throw new Error('training already running');
  const first = (s.metricsHistory.at(-1)?.iteration ?? 0) + 1;
  s.status = {
    ...s.status,
    running: true,
    stopRequested: false,
    error: null,
    currentIteration: first,
    targetIterations: first + s.trainingConfig.iterations - 1,
  };
  save();
  (async () => {
    try {
      for (let it = first; it <= s.status.targetIterations; it++) {
        if (s.status.stopRequested) {
          log('stopped by expert');
          break;
        }
        s.status.currentIteration = it;
        await runIteration(it);
      }
    } catch (e) {
      s.status.error = (e as Error).message;
      log(`error: ${(e as Error).message}`);
    } finally {
      s.status.running = false;
      s.status.step = 'idle';
      save();
    }
  })();
}

export function stopTraining() {
  getState().status.stopRequested = true;
  log('stop requested; finishing current iteration');
  save();
}
