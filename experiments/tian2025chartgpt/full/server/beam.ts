// tool_2: beam bookkeeping, elimination of invalid candidates, and top-k selection (pure, deterministic).
import { composeSpec } from '../shared/config.ts';
import { SANITIZERS, isComplete, validateAnswers } from '../shared/subtasks.ts';
import type { CandidatePath, RetainedCandidate, SubtaskId, TableContext } from '../shared/types.ts';

export interface Alternative {
  answer: unknown;
  probability: number;
}

/** Normalise model-reported probabilities into a distribution over the returned alternatives. */
export function normalise(alts: Alternative[]): Alternative[] {
  const ps = alts.map((a) => (Number.isFinite(a.probability) && a.probability > 0 ? a.probability : 0.01));
  const total = ps.reduce((a, b) => a + b, 0);
  return alts.map((a, i) => ({ answer: a.answer, probability: ps[i] / total }));
}

/** Extend one path with alternatives for a subtask, dropping invalid answers (tool_2 elimination). */
export function extendPath(path: CandidatePath, subtask: SubtaskId, alts: Alternative[], ctx: TableContext): CandidatePath[] {
  const out: CandidatePath[] = [];
  const seen = new Set<string>();
  for (const alt of normalise(alts)) {
    const clean = SANITIZERS[subtask](alt.answer, ctx, path.answers);
    if (clean === null) continue;
    const key = JSON.stringify(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      answers: { ...path.answers, [subtask]: clean },
      logProb: path.logProb + Math.log(Math.max(alt.probability, 1e-6)),
      stepProbs: { ...path.stepProbs, [subtask]: alt.probability },
    });
  }
  return out;
}

/** Keep the highest-probability distinct paths (beam pruning). */
export function prune(paths: CandidatePath[], width: number): CandidatePath[] {
  const best = new Map<string, CandidatePath>();
  for (const p of paths) {
    const key = JSON.stringify(p.answers);
    const prev = best.get(key);
    if (!prev || prev.logProb < p.logProb) best.set(key, p);
  }
  return [...best.values()].sort((a, b) => b.logProb - a.logProb).slice(0, width);
}

/** tool_2 select: candidate_paths_6 → retained_paths_1 (valid, complete, distinct charts, top-k) */
export function selectTopK(paths: CandidatePath[], ctx: TableContext, k: number): RetainedCandidate[] {
  const out: RetainedCandidate[] = [];
  const seenSpecs = new Set<string>();
  for (const p of [...paths].sort((a, b) => b.logProb - a.logProb)) {
    if (!isComplete(p.answers) || !validateAnswers(p.answers, ctx).valid) continue;
    const spec = composeSpec(p.answers, ctx);
    const key = JSON.stringify(spec);
    if (seenSpecs.has(key)) continue;
    seenSpecs.add(key);
    out.push({ ...p, answers: p.answers, spec });
    if (out.length >= k) break;
  }
  return out;
}
