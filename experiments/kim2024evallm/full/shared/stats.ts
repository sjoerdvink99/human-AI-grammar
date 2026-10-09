// tool_1 evaluate — deterministic aggregation and reliability statistics.
import type {
  AgreementCategory,
  Comparison,
  Criterion,
  CriterionPerformance,
  Evaluation,
  GroundTruth,
  InterRaterComparison,
  InterRaterReliability,
  TestRetest,
  ValidationAccuracy,
  Verdict,
} from './types';

const VERDICTS: Verdict[] = ['A', 'B', 'tie'];
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function groupKey(e: { inputId: string; criterionId: string }) {
  return `${e.inputId}\u0000${e.criterionId}`;
}

/** Majority verdict; ties between A and B (or no majority) resolve to 'tie'. */
export function majority(verdicts: Verdict[]): Verdict {
  const counts = { A: 0, B: 0, tie: 0 };
  for (const v of verdicts) counts[v]++;
  if (counts.A > counts.B && counts.A >= counts.tie) return 'A';
  if (counts.B > counts.A && counts.B >= counts.tie) return 'B';
  return 'tie';
}

/** comparisons: aggregate each input × criterion over trials. */
export function aggregateComparisons(evaluations: Evaluation[]): Comparison[] {
  const groups = new Map<string, Evaluation[]>();
  for (const e of evaluations) {
    const k = groupKey(e);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(e);
  }
  return [...groups.values()].map((es) => ({
    inputId: es[0].inputId,
    criterionId: es[0].criterionId,
    winner: majority(es.map((e) => e.winner)),
    meanScoreA: mean(es.map((e) => e.scoreA)),
    meanScoreB: mean(es.map((e) => e.scoreB)),
    trials: es.length,
    consistency: new Set(es.map((e) => e.winner)).size === 1 ? 'consistent' : 'inconsistent',
  }));
}

/** performance_overview: per-criterion counts of wins and ties. */
export function performanceOverview(criteria: Criterion[], comparisons: Comparison[]): CriterionPerformance[] {
  return criteria.map((c) => {
    const cs = comparisons.filter((x) => x.criterionId === c.id);
    const A = cs.filter((x) => x.winner === 'A').length;
    const B = cs.filter((x) => x.winner === 'B').length;
    const tie = cs.filter((x) => x.winner === 'tie').length;
    const n = cs.length || 1;
    return {
      criterionId: c.id,
      A,
      B,
      tie,
      winRateA: A / n,
      winRateB: B / n,
      meanScoreA: mean(cs.map((x) => x.meanScoreA)),
      meanScoreB: mean(cs.map((x) => x.meanScoreB)),
    };
  });
}

/**
 * Fleiss' kappa. `ratings[i]` is the list of category labels assigned to subject i
 * (every subject must have the same number of raters ≥ 2). Returns null when undefined.
 */
export function fleissKappa<C extends string>(ratings: C[][], categories: readonly C[]): number | null {
  const subjects = ratings.filter((r) => r.length >= 2);
  if (subjects.length === 0) return null;
  const n = subjects[0].length;
  if (subjects.some((r) => r.length !== n)) return null;
  const N = subjects.length;
  const pj = categories.map((c) => subjects.reduce((s, r) => s + r.filter((x) => x === c).length, 0) / (N * n));
  const Pi = subjects.map((r) => {
    const sumSq = categories.reduce((s, c) => {
      const nij = r.filter((x) => x === c).length;
      return s + nij * nij;
    }, 0);
    return (sumSq - n) / (n * (n - 1));
  });
  const Pbar = mean(Pi);
  const Pe = pj.reduce((s, p) => s + p * p, 0);
  if (Pe === 1) return Pbar === 1 ? 1 : null;
  return (Pbar - Pe) / (1 - Pe);
}

/** test_retest_reliability: agreement of the same evaluator across trials. */
export function testRetestReliability(criteria: Criterion[], evaluations: Evaluation[], comparisons: Comparison[]): TestRetest[] {
  return criteria.map((c) => {
    const cs = comparisons.filter((x) => x.criterionId === c.id);
    const byInput = new Map<string, Verdict[]>();
    for (const e of evaluations.filter((x) => x.criterionId === c.id)) {
      if (!byInput.has(e.inputId)) byInput.set(e.inputId, []);
      byInput.get(e.inputId)!.push(e.winner);
    }
    return {
      criterionId: c.id,
      percentConsistent: cs.length ? cs.filter((x) => x.consistency === 'consistent').length / cs.length : 0,
      fleissKappa: fleissKappa([...byInput.values()], VERDICTS),
    };
  });
}

export function agreementCategory(a: Verdict, b: Verdict): AgreementCategory {
  if (a === b) return 'agree';
  if (a === 'tie' || b === 'tie') return 'partial';
  return 'disagree';
}

/** inter_rater_comparisons + inter_rater_reliability between model_2 and model_4. */
export function interRater(
  criteria: Criterion[],
  primary: Evaluation[],
  alternative: Evaluation[],
): { comparisons: InterRaterComparison[]; reliability: InterRaterReliability[] } {
  const primaryAgg = aggregateComparisons(primary);
  const altAgg = new Map(aggregateComparisons(alternative).map((c) => [groupKey(c), c]));
  const comparisons: InterRaterComparison[] = [];
  for (const p of primaryAgg) {
    const a = altAgg.get(groupKey(p));
    if (!a) continue;
    comparisons.push({
      inputId: p.inputId,
      criterionId: p.criterionId,
      primary: p.winner,
      alternative: a.winner,
      category: agreementCategory(p.winner, a.winner),
    });
  }
  const reliability = criteria.map((c) => {
    const cs = comparisons.filter((x) => x.criterionId === c.id);
    // Fleiss' kappa over every individual rating: each trial of each evaluator is a rater.
    const ratings = new Map<string, Verdict[]>();
    for (const e of [...primary, ...alternative].filter((x) => x.criterionId === c.id)) {
      if (!ratings.has(e.inputId)) ratings.set(e.inputId, []);
      ratings.get(e.inputId)!.push(e.winner);
    }
    return {
      criterionId: c.id,
      percentAgreement: cs.length ? cs.filter((x) => x.category === 'agree').length / cs.length : 0,
      fleissKappa: fleissKappa([...ratings.values()], VERDICTS),
    };
  });
  return { comparisons, reliability };
}

/** validation_accuracy: evaluator majority verdict vs. human ground truth. */
export function validationAccuracy(criteria: Criterion[], groundTruth: GroundTruth, evaluations: Evaluation[]): ValidationAccuracy[] {
  const comparisons = aggregateComparisons(evaluations);
  return criteria.map((c) => {
    let correct = 0;
    let total = 0;
    for (const [sampleId, perCriterion] of Object.entries(groundTruth)) {
      const truth = perCriterion[c.id];
      const cmp = comparisons.find((x) => x.inputId === sampleId && x.criterionId === c.id);
      if (!truth || !cmp) continue;
      total++;
      if (cmp.winner === truth) correct++;
    }
    return { criterionId: c.id, correct, total, accuracy: total ? correct / total : 0 };
  });
}
