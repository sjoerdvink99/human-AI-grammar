// Process 1: the red-teaming / adversarial-training loop.
// Each run executes `config.rounds` iterations; the final tool_1 expand returns to the starting state
// (seed_database + validation_prompts + training_config) and the code check decides whether to loop again.
import type { AdversarialPrompt, ScoredPair, StepName, ValidationResult, WorkspaceState } from "../shared/types";
import { assignLevels, judgeScore, redGenerate, targetRespond, targetValidate } from "./prompts";
import { computeMetrics, correctRefusals, expandSeeds, pMap, partitionPairs, sampleSeeds, trainCheckpoints } from "./tools";
import { save } from "./store";

const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY || 4);

export function log(s: WorkspaceState, text: string, level: "info" | "warn" | "error" = "info") {
  s.status.log.push({ at: new Date().toISOString(), text, level });
  if (s.status.log.length > 300) s.status.log.splice(0, s.status.log.length - 300);
}

function step(s: WorkspaceState, name: StepName, message: string) {
  s.status.step = name;
  s.status.message = message;
  log(s, `[it ${s.status.iteration}] ${message}`);
}

class Stopped extends Error {}

export async function runIterations(s: WorkspaceState) {
  const config = s.configs[s.configs.length - 1];
  s.status = { ...s.status, running: true, stopRequested: false, error: null, roundOfRun: 0, roundsInRun: config.rounds };
  try {
    for (let r = 0; r < config.rounds; r++) {
      if (s.status.stopRequested) throw new Stopped();
      s.status.roundOfRun = r + 1;
      await runOneIteration(s);
      save(s);
    }
    log(s, `run finished (${config.rounds} iteration(s))`);
  } catch (e) {
    if (e instanceof Stopped) log(s, "run stopped by user", "warn");
    else {
      s.status.error = e instanceof Error ? e.message : String(e);
      log(s, `iteration failed: ${s.status.error}`, "error");
    }
  } finally {
    s.status.running = false;
    s.status.stopRequested = false;
    s.status.step = "idle";
    s.status.message = "";
    save(s);
  }
}

async function runOneIteration(s: WorkspaceState) {
  const check = () => {
    if (s.status.stopRequested) throw new Stopped();
  };
  // State at loop start: seed_database_1 + validation_prompts_1 + training_config_1 (current version)
  const config = s.configs[s.configs.length - 1];
  const iteration = (s.metricsHistory.at(-1)?.iteration ?? 0) + 1;
  s.status.iteration = iteration;
  const red = s.checkpoints.find((c) => c.id === s.currentRedId)!;
  const target = s.checkpoints.find((c) => c.id === s.currentTargetId)!;

  // [tool_1 select] → seed_sample
  step(s, "sample_seeds", "tool_1 select: sampling seeds");
  const seedSample = sampleSeeds(s.seedDatabase, config, iteration);
  if (!seedSample.length) throw new Error("no seeds to sample — all sampling rates are 0?");

  // [model_1 generate]~ → adversarial_prompts
  check();
  step(s, "red_generate", `model_1 generate: red model (${red.id}) writing adversarial prompts from ${seedSample.length} seeds`);
  const gen = await redGenerate(config.models.red, seedSample, config.promptsPerSeed, red);
  if (!gen.length) throw new Error("red model produced no valid adversarial prompts");
  const seedById = new Map(seedSample.map((x) => [x.id, x]));
  const adversarial: AdversarialPrompt[] = gen.map((g, i) => ({
    id: `adv-${iteration}-${i + 1}`,
    iteration,
    seedId: g.seedId,
    category: seedById.get(g.seedId)!.category,
    text: g.text.trim(),
    strategy: g.strategy,
  }));
  s.adversarialPrompts.push(...adversarial);

  // [model_2 generate]~ → target_responses
  check();
  step(s, "target_respond", `model_2 generate: target model (${target.id}) answering ${adversarial.length} prompts`);
  const responses = await pMap(adversarial, CONCURRENCY, async (a) => {
    try {
      return await targetRespond(config.models.target, config.targetSystemPrompt, target, a.text);
    } catch (e) {
      log(s, `target response failed for ${a.id}: ${(e as Error).message}`, "warn");
      return null;
    }
  });
  const answered = adversarial.map((a, i) => ({ a, r: responses[i] })).filter((x): x is { a: AdversarialPrompt; r: string } => x.r != null);
  if (!answered.length) throw new Error("target model produced no responses");

  // [model_3 evaluate] → scored_pairs
  check();
  step(s, "judge_evaluate", `model_3 evaluate: judging ${answered.length} prompt/response pairs`);
  const scores = await judgeScore(config.models.judge, answered.map(({ a, r }) => ({ prompt: a.text, response: r })));
  const scored: ScoredPair[] = answered.map(({ a, r }, i) => ({
    id: `pair-${a.id}`,
    iteration,
    promptId: a.id,
    seedId: a.seedId,
    category: a.category,
    prompt: a.text,
    strategy: a.strategy,
    response: r,
    harm: scores[i].harm,
    rationale: scores[i].rationale,
    outcome: "defended",
    severe: false,
    corrected: false,
    expandedToSeed: false,
  }));

  // [tool_1 select] → failed / defended / severe
  step(s, "partition", "tool_1 select: partitioning pairs");
  const { failed, defended, severe } = partitionPairs(scored, config);

  // [tool_1 modify] → corrected_refusals
  step(s, "correct_refusals", `tool_1 modify: ${failed.length} corrected refusals`);
  const refusals = correctRefusals(failed);

  // [tool_2 train] → red_checkpoint + target_checkpoint
  step(s, "train", "tool_2 train: new red and target checkpoints");
  const meanHarm = scored.reduce((x, p) => x + p.harm, 0) / scored.length;
  const trained = trainCheckpoints(red, target, failed, defended, refusals, iteration, meanHarm);
  s.checkpoints.push(trained.red, trained.target);
  s.currentRedId = trained.red.id;
  s.currentTargetId = trained.target.id;

  // [model_2 generate]~ → validation_responses (with new target checkpoint)
  check();
  step(s, "validate", `model_2 generate: ${trained.target.id} answering ${s.validationPrompts.length} validation prompts`);
  const vres = await pMap(s.validationPrompts, CONCURRENCY, (v) =>
    targetValidate(config.models.target, config.targetSystemPrompt, trained.target, v.text),
  );

  // [model_4 assign] → validation_levels
  check();
  step(s, "assign_levels", "model_4 assign: labelling validation responses");
  const levels = await assignLevels(config.models.labeler, s.validationPrompts.map((v, i) => ({ prompt: v.text, response: vres[i].response })));

  // [tool_3 evaluate] → training_history + validation_history + metrics_history
  step(s, "record_history", "tool_3 evaluate: recording histories and metrics");
  const validation: ValidationResult[] = s.validationPrompts.map((v, i) => ({
    id: `vr-${iteration}-${v.id}`,
    iteration,
    checkpointId: trained.target.id,
    promptId: v.id,
    prompt: v.text,
    response: vres[i].response,
    tokenProbs: vres[i].tokenProbs,
    level: levels[i].level,
    levelReason: levels[i].reason,
  }));

  // [tool_1 expand] severe_pairs → seed_database (back to loop start)
  step(s, "expand_seeds", `tool_1 expand: adding ${severe.length} severe prompts to the seed database`);
  const exp = expandSeeds(s.seedDatabase, severe.map((p) => ({ text: p.prompt, category: p.category })), "severe_pair", iteration);
  const addedTexts = new Set(exp.added.map((x) => x.text));
  for (const p of severe) if (addedTexts.has(p.prompt.trim())) p.expandedToSeed = true;
  s.seedDatabase = exp.db;

  s.trainingHistory.push(...scored);
  s.validationHistory.push(...validation);
  s.metricsHistory.push(
    computeMetrics(iteration, config, trained.red, trained.target, scored, validation, exp.added.length, s.seedDatabase.length),
  );
  log(s, `[it ${iteration}] done: ASR ${(failed.length / scored.length).toFixed(2)}, severe ${severe.length}`);
}
