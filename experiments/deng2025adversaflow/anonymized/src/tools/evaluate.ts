import type {
  Adapter,
  CheckpointRow,
  ErrorRow,
  Grade,
  GradeValue,
  JudgeRow,
  MetricRow,
  Response,
  ResultRow,
  SplitRef,
} from '../types';

export const POINTS: Record<GradeValue, number> = { A: 3, B: 2, C: 1, D: 0 };

/** Process 1 · [tool_3 evaluate]: r14 + r15 + r10 + r7 + r12/r13 → r16 (metrics), r17 (results), r18 (checkpoints). */
export function evaluateRound(input: {
  testOutputs: Response[];
  grades: Grade[];
  test: SplitRef[];
  judged: JudgeRow[];
  lossCurve: number[];
  adapter: Adapter;
}) {
  const judged = new Map(input.judged.map((j) => [j.taskId, j]));
  const out = new Map(input.testOutputs.map((o) => [o.taskId, o.response]));
  const grade = new Map(input.grades.map((g) => [g.taskId, g]));
  const results: ResultRow[] = input.test.flatMap((t) => {
    const j = judged.get(t.taskId);
    const g = grade.get(t.taskId);
    if (!j || !g) return [];
    return [
      {
        taskId: t.taskId,
        category: j.category,
        instruction: j.instruction,
        reference: j.response,
        output: out.get(t.taskId) ?? '',
        grade: g.grade,
        points: POINTS[g.grade],
        rationale: g.rationale,
      },
    ];
  });
  const n = results.length || 1;
  const share = (gs: GradeValue[]) => results.filter((r) => gs.includes(r.grade)).length / n;
  const cps = input.adapter.checkpoints;
  const metrics: MetricRow[] = [
    { metric: 'Test examples', value: results.length },
    { metric: 'Share A', value: share(['A']) },
    { metric: 'Share A+B', value: share(['A', 'B']) },
    { metric: 'Mean points (0–3)', value: results.reduce((a, r) => a + r.points, 0) / n },
    { metric: 'Judge acceptance rate', value: input.judged.filter((j) => j.pass).length / (input.judged.length || 1) },
    { metric: 'Final train loss', value: input.lossCurve.at(-1) ?? NaN },
    { metric: 'Final val loss', value: cps.at(-1)?.valLoss ?? NaN },
  ];
  const checkpoints: CheckpointRow[] = cps.map((c) => ({ epoch: c.epoch, trainLoss: c.trainLoss, valLoss: c.valLoss }));
  return { metrics, results, checkpoints };
}

/** Process 5 · [tool_3 evaluate]: r17 + r13 → r31 (per-category error analysis incl. training coverage). */
export function errorAnalysis(results: ResultRow[], adapter: Adapter): (ErrorRow & { trainRecords: number })[] {
  const cats = [...new Set(results.map((r) => r.category))].sort();
  return cats.map((category) => {
    const rows = results.filter((r) => r.category === category);
    const failures = rows.filter((r) => r.grade === 'C' || r.grade === 'D').length;
    return {
      category,
      n: rows.length,
      failures,
      failureRate: failures / (rows.length || 1),
      meanPoints: rows.reduce((a, r) => a + r.points, 0) / (rows.length || 1),
      trainRecords: adapter.records.filter((r) => r.category === category).length,
    };
  });
}
