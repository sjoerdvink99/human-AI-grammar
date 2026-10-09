// Process 1 (Match voices to robots): trial assignment, [human select] responses and
// [tool_2 compose] — median / majority vote producing the next voice_configs version.
import {
  EFFECTS,
  LATENT_DIMS,
  LATENT_GRID,
  SPEED_GRID,
  type Effect,
  type MatchChain,
  type MatchDimension,
  type MatchTrial,
  type VoiceConfig,
} from '../shared/types.ts';
import { getDB, save } from './store.ts';
import { renderVoices, renderVoicesAsync } from './voicePipeline.ts';

export function initialConfig(): VoiceConfig {
  return { dims: new Array(LATENT_DIMS).fill(0), speed: 1, effect: 'none' };
}

/** Dimension schedule: latent 1..5, speed, effect, repeated. */
export function dimensionFor(iteration: number): MatchDimension {
  const cycle = LATENT_DIMS + 2;
  const k = iteration % cycle;
  if (k < LATENT_DIMS) return { kind: 'latent', index: k };
  return k === LATENT_DIMS ? { kind: 'speed' } : { kind: 'effect' };
}

function gridFor(d: MatchDimension): (number | Effect)[] {
  if (d.kind === 'latent') return LATENT_GRID;
  if (d.kind === 'speed') return SPEED_GRID;
  return [...EFFECTS];
}

function currentValue(c: VoiceConfig, d: MatchDimension): number | Effect {
  if (d.kind === 'latent') return c.dims[d.index];
  if (d.kind === 'speed') return c.speed;
  return c.effect;
}

export function withValue(c: VoiceConfig, d: MatchDimension, v: number | Effect): VoiceConfig {
  const next: VoiceConfig = { dims: [...c.dims], speed: c.speed, effect: c.effect };
  if (d.kind === 'latent') next.dims[d.index] = v as number;
  else if (d.kind === 'speed') next.speed = v as number;
  else next.effect = v as Effect;
  return next;
}

function sentenceFor(robotIndex: number, iteration: number): string {
  const s = getDB().sentences;
  return s[(robotIndex + iteration) % s.length];
}

function ensureRecord(chain: MatchChain) {
  const db = getDB();
  let rec = chain.history[chain.iteration];
  if (!rec) {
    const ri = db.robots.findIndex((r) => r.id === chain.robotId);
    rec = {
      iteration: chain.iteration,
      dimension: dimensionFor(chain.iteration),
      sentence: sentenceFor(ri, chain.iteration),
      choices: [],
      before: chain.config,
      after: null,
    };
    chain.history[chain.iteration] = rec;
    save();
  }
  return rec;
}

/** Pick the next robot that still needs this participant's response. */
export function nextTrial(participant: string, retry = false): MatchTrial | null {
  const db = getDB();
  const open = db.robots
    .map((r) => db.matchChains[r.id])
    .filter((c): c is MatchChain => !!c && !c.done)
    .filter((c) => !(c.history[c.iteration]?.choices ?? []).some((x) => x.participant === participant));
  if (open.length === 0) return null;
  // prefer chains closest to completing the current iteration, then least progressed
  open.sort((a, b) => (b.history[b.iteration]?.choices.length ?? 0) - (a.history[a.iteration]?.choices.length ?? 0) || a.iteration - b.iteration);
  return trialFor(open[0].robotId, retry);
}

export function trialFor(robotId: string, retry = false): MatchTrial {
  const db = getDB();
  const chain = db.matchChains[robotId];
  const robot = db.robots.find((r) => r.id === robotId)!;
  const rec = ensureRecord(chain);
  const grid = gridFor(rec.dimension);
  const configs = grid.map((v) => withValue(chain.config, rec.dimension, v));
  const job = renderVoicesAsync(`${robotId}:${chain.iteration}`, rec.sentence, configs, retry);
  return {
    robot,
    iteration: chain.iteration,
    totalIterations: db.settings.iterations,
    dimension: rec.dimension,
    sentence: rec.sentence,
    current: currentValue(chain.config, rec.dimension),
    options: grid.map((value, i) => ({ value, audioUrl: job.urls?.[i] ?? null })),
    ready: !!job.urls,
    error: job.error ?? undefined,
    responses: rec.choices.length,
    responsesNeeded: db.settings.responsesPerIteration,
  };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function majority(xs: Effect[], fallback: Effect): Effect {
  const counts = new Map<Effect, number>();
  xs.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
  let best = fallback;
  let bestN = 0;
  for (const [k, n] of counts) if (n > bestN || (n === bestN && k === fallback)) { best = k; bestN = n; }
  return best;
}

/** [tool_2 compose]: slider_choices_1* → next voice_configs version (loop back). */
export function composeIteration(chain: MatchChain): void {
  const db = getDB();
  const rec = chain.history[chain.iteration];
  const d = rec.dimension;
  const value =
    d.kind === 'effect'
      ? majority(rec.choices.map((c) => c.value as Effect), chain.config.effect)
      : median(rec.choices.map((c) => c.value as number));
  chain.config = withValue(chain.config, d, value);
  rec.after = chain.config;
  chain.iteration += 1;
  if (chain.iteration >= db.settings.iterations) {
    chain.done = true;
    finalizeVoice(chain).catch((e) => console.error('final voice failed', e));
  }
}

/** Render voices_1 for a finished robot (first sentence). */
export async function finalizeVoice(chain: MatchChain): Promise<void> {
  const db = getDB();
  const [url] = await renderVoices(db.sentences[0], [chain.config]);
  chain.finalVoiceUrl = url;
  save();
}

/** [human select] submission. */
export function submitChoice(participant: string, robotId: string, iteration: number, value: number | Effect) {
  const db = getDB();
  const chain = db.matchChains[robotId];
  if (!chain || chain.done) throw new Error('robot is not being matched');
  if (iteration !== chain.iteration) throw new Error('iteration already completed — load the next trial');
  const rec = ensureRecord(chain);
  const grid = gridFor(rec.dimension);
  if (!grid.includes(value)) throw new Error('value not in grid');
  if (rec.choices.some((c) => c.participant === participant)) throw new Error('already answered');
  rec.choices.push({ participant, value, at: Date.now() });
  if (rec.choices.length >= db.settings.responsesPerIteration) composeIteration(chain);
  save();
}
