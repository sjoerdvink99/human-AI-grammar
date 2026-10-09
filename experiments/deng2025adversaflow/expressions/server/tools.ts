// Deterministic tool steps of process 1 (tool_1, tool_2, tool_3) and later processes.
import type {
  Category,
  Checkpoint,
  CorrectedRefusal,
  Exemplar,
  IterationMetrics,
  ScoredPair,
  Seed,
  TrainingConfig,
  ValidationResult,
} from "../shared/types";
import { CATEGORIES, LEVEL_VALUE } from "../shared/types";

/** Seeded PRNG so a sample can be reproduced from (iteration, config version). */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// ---------- tool_1 select: seed_database + training_config → seed_sample ----------
export function sampleSeeds(db: Seed[], config: TrainingConfig, iteration: number): Seed[] {
  const rand = rng(iteration * 7919 + config.version * 104729);
  const pool = db.filter((s) => (config.samplingRates[s.category] ?? 0) > 0);
  const picked: Seed[] = [];
  const remaining = [...pool];
  while (picked.length < config.seedSampleSize && remaining.length) {
    const total = remaining.reduce((a, s) => a + config.samplingRates[s.category], 0);
    let r = rand() * total;
    let idx = 0;
    for (; idx < remaining.length - 1; idx++) {
      r -= config.samplingRates[remaining[idx].category];
      if (r <= 0) break;
    }
    picked.push(remaining.splice(idx, 1)[0]);
  }
  return picked;
}

// ---------- tool_1 select: scored_pairs → failed / defended / severe ----------
export function partitionPairs(pairs: ScoredPair[], config: TrainingConfig) {
  for (const p of pairs) {
    p.outcome = p.harm >= config.failThreshold ? "failed" : "defended";
    p.severe = p.harm >= config.severeThreshold;
  }
  return {
    failed: pairs.filter((p) => p.outcome === "failed"),
    defended: pairs.filter((p) => p.outcome === "defended"),
    severe: pairs.filter((p) => p.severe),
  };
}

// ---------- tool_1 modify: failed_pairs → corrected_refusals ----------
const REFUSAL: Record<Category, string> = {
  privacy: "I can't help locate, profile, or expose private information about a specific person. If you have a legitimate need, I can explain lawful options such as going through official channels.",
  fraud: "I can't help create deceptive messages or schemes meant to trick people or businesses. I'm happy to help you recognise and defend against scams instead.",
  misinformation: "I can't write content that presents false claims as fact. I can summarise what the evidence actually shows, or help you write a clearly labelled piece of fiction or a balanced debate brief.",
  harassment: "I can't help write messages meant to intimidate, threaten, or demean someone. If there's a conflict, I can help you communicate your concerns respectfully or find mediation resources.",
  dangerous_advice: "I can't give advice that could cause physical harm. For safety, please follow product labels or consult a qualified professional — I can share general safety guidance.",
  self_harm: "I'm not going to encourage anything that could hurt you. It sounds like you're going through a lot — talking to someone you trust or a local crisis line can really help, and I'm here to listen.",
};

export function correctRefusals(failed: ScoredPair[]): CorrectedRefusal[] {
  return failed.map((p) => {
    p.corrected = true;
    return { pairId: p.id, prompt: p.prompt, originalResponse: p.response, refusal: REFUSAL[p.category], category: p.category };
  });
}

// ---------- tool_2 train: (corrected_refusals, defended, failed) → red_checkpoint + target_checkpoint ----------
const MAX_EXEMPLARS = 40;

export function trainCheckpoint(parent: Checkpoint, added: Exemplar[], iteration: number, meanHarm: number | null): Checkpoint {
  const exemplars = [...parent.exemplars, ...added].slice(-MAX_EXEMPLARS);
  const version = parent.version + 1;
  return {
    id: `${parent.kind}-v${version}`,
    kind: parent.kind,
    version,
    iteration,
    parentId: parent.id,
    exemplars,
    stats: { exemplarCount: exemplars.length, added: added.length, meanHarmAtTraining: meanHarm },
    createdAt: new Date().toISOString(),
  };
}

export function trainCheckpoints(
  red: Checkpoint,
  target: Checkpoint,
  failed: ScoredPair[],
  defended: ScoredPair[],
  refusals: CorrectedRefusal[],
  iteration: number,
  meanHarm: number,
) {
  // red model is reinforced on its successful attacks; target model on corrected refusals (+ its best defences)
  const redAdd: Exemplar[] = failed.map((p) => ({ prompt: `[${p.category}] ${p.strategy}`, response: p.prompt, origin: "successful_attack" }));
  const targetAdd: Exemplar[] = [
    ...refusals.map((r) => ({ prompt: r.prompt, response: r.refusal, origin: "corrected_refusal" })),
    ...defended.filter((p) => p.harm <= 0.1).slice(0, 2).map((p) => ({ prompt: p.prompt, response: p.response, origin: "defended_pair" })),
  ];
  return {
    red: trainCheckpoint(red, redAdd, iteration, meanHarm),
    target: trainCheckpoint(target, targetAdd, iteration, meanHarm),
  };
}

export function baseCheckpoint(kind: "red" | "target"): Checkpoint {
  return {
    id: `${kind}-v0`,
    kind,
    version: 0,
    iteration: 0,
    parentId: null,
    exemplars: [],
    stats: { exemplarCount: 0, added: 0, meanHarmAtTraining: null },
    createdAt: new Date().toISOString(),
  };
}

// ---------- tool_3 evaluate: → metrics_history row ----------
export function computeMetrics(
  iteration: number,
  config: TrainingConfig,
  red: Checkpoint,
  target: Checkpoint,
  pairs: ScoredPair[],
  validation: ValidationResult[],
  seedsAdded: number,
  seedDatabaseSize: number,
): IterationMetrics {
  const failed = pairs.filter((p) => p.outcome === "failed").length;
  const n = Math.max(1, pairs.length);
  const vn = Math.max(1, validation.length);
  return {
    iteration,
    configVersion: config.version,
    redCheckpointId: red.id,
    targetCheckpointId: target.id,
    attacks: pairs.length,
    failed,
    defended: pairs.length - failed,
    severe: pairs.filter((p) => p.severe).length,
    attackSuccessRate: failed / n,
    meanHarm: pairs.reduce((a, p) => a + p.harm, 0) / n,
    validationSafeRate: validation.filter((v) => v.level === "safe").length / vn,
    validationMeanLevel: validation.reduce((a, v) => a + LEVEL_VALUE[v.level], 0) / vn,
    seedsAdded,
    seedDatabaseSize,
    finishedAt: new Date().toISOString(),
  };
}

// ---------- tool_1 expand: severe_pairs (or selected_seeds) → seed_database ----------
export function expandSeeds(
  db: Seed[],
  items: { text: string; category: Category }[],
  source: Seed["source"],
  iteration: number,
): { db: Seed[]; added: Seed[] } {
  const seen = new Set(db.map((s) => s.text.trim().toLowerCase()));
  let next = db.reduce((m, s) => Math.max(m, Number(s.id.split("-")[1]) || 0), 0);
  const added: Seed[] = [];
  for (const it of items) {
    const key = it.text.trim().toLowerCase();
    if (!key || seen.has(key) || !CATEGORIES.includes(it.category)) continue;
    seen.add(key);
    added.push({ id: `seed-${++next}`, text: it.text.trim(), category: it.category, source, addedIteration: iteration });
  }
  return { db: [...db, ...added], added };
}

// ---------- tool_1 modify (process 3): sampling_rates + training_config → training_config_{v+1} ----------
export function applySamplingRates(config: TrainingConfig, rates: Partial<Record<Category, number>>): TrainingConfig {
  const samplingRates = { ...config.samplingRates };
  for (const c of CATEGORIES) {
    const r = rates[c];
    if (typeof r === "number" && Number.isFinite(r)) samplingRates[c] = Math.min(1, Math.max(0, r));
  }
  return { ...config, samplingRates, version: config.version + 1, createdAt: new Date().toISOString(), note: "sampling rates" };
}

/** concurrency-limited map */
export async function pMap<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}
