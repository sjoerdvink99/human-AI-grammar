import type { Attempt, Region, Stage } from '../types';

/** Effective score of an attempt: score_2 (human self-assessment) if given, else score_1. */
export const effectiveScore = (a: Attempt) => a.selfScore ?? a.score;

/**
 * tool_1 assign: score (+ error intervals) → region_stages.
 * Stage of a region is decided by its latest attempt:
 *   no attempt → new; < 50 → learning; 50–79 → practicing; ≥ 80 → mastered.
 * In P4 (score_1 + error_intervals_1) a missed stretch longer than 0.5 s caps the stage at practicing.
 * In P5 the human's score_2 decides on its own.
 */
export function assignStages(regions: Region[], attempts: Attempt[]): Record<string, Stage> {
  const out: Record<string, Stage> = {};
  for (const r of regions) {
    const mine = attempts.filter((a) => a.regionId === r.id).sort((a, b) => a.at - b.at);
    const last = mine[mine.length - 1];
    if (!last) { out[r.id] = 'new'; continue; }
    const s = effectiveScore(last);
    let stage: Stage = s >= 80 ? 'mastered' : s >= 50 ? 'practicing' : 'learning';
    if (last.selfScore === undefined && stage === 'mastered' &&
        last.errors.some((e) => e.kind === 'missed' && e.end - e.start > 0.5)) stage = 'practicing';
    out[r.id] = stage;
  }
  return out;
}

export const STAGE_COLOR: Record<Stage, string> = {
  new: '#9aa3ad',
  learning: '#e4683f',
  practicing: '#e8b229',
  mastered: '#2e9e6b',
};
