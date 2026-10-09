// P4 [tool execute]: storyline_candidates_1* + consistency_assessment_1 -> accept or loop back
// to (consistency_frame_1 + storyline_settings_1) for another generation round.
import type { ConsistencyAssessment, StorylineCandidate, StorylineSettings } from '../types.ts';

export interface ConsistencyCheckResult {
  passing: number[]; // candidate indices that pass
  regenerate: boolean; // true → loop back and generate again
}

export function executeConsistencyCheck(
  candidates: StorylineCandidate[],
  assessment: ConsistencyAssessment,
  settings: StorylineSettings,
  round: number, // 1-based
): ConsistencyCheckResult {
  const passing = candidates
    .map((_, i) => i)
    .filter((i) => {
      const a = assessment.assessments.find((x) => x.candidateIndex === i);
      return !!a && a.consistent && a.score >= settings.minScore;
    });
  return { passing, regenerate: passing.length === 0 && round < settings.maxRounds };
}
