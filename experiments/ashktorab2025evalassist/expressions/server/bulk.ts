// Processes 3 and 4: [tool execute] runs the translated criteria JSON over every CSV row.
import type { CriteriaJson, EvaluatorId, RunEvent } from '../shared/types.ts';
import { directRowToInputs, pairwiseRowToInputs, type CsvRow } from '../shared/tools.ts';
import { runDirect, runPairwise } from './pipeline.ts';

export const MAX_BULK_ROWS = 100;

export async function executeBulk(
  criteriaJson: CriteriaJson,
  rows: CsvRow[],
  evaluator: EvaluatorId,
  emit: (e: RunEvent) => void,
): Promise<CsvRow[]> {
  if (rows.length === 0) throw new Error('CSV has no rows.');
  if (rows.length > MAX_BULK_ROWS) throw new Error(`At most ${MAX_BULK_ROWS} rows per bulk run.`);
  emit({ type: 'step', step: 'execute', status: 'start' });
  const out = await Promise.all(
    rows.map(async (row, index) => {
      let result: CsvRow;
      try {
        result = criteriaJson.mode === 'direct' ? await directRow(criteriaJson, row, evaluator) : await pairwiseRow(criteriaJson, row, evaluator);
      } catch (e) {
        result = { ...row, error: (e as Error).message };
      }
      emit({ type: 'item', step: 'execute', index, value: result });
      return result;
    }),
  );
  emit({ type: 'step', step: 'execute', status: 'done' });
  return out;
}

async function directRow(cj: Extract<CriteriaJson, { mode: 'direct' }>, row: CsvRow, evaluator: EvaluatorId): Promise<CsvRow> {
  const { response, context } = directRowToInputs(row);
  const res = await runDirect({ responses: [response], context, criteria: cj.criteria, expected: [null], evaluator });
  const r = res.rows[0];
  return {
    ...row,
    judgment: r.judgment,
    reordered_judgment: r.reorderedJudgment,
    positional_bias: String(r.positionalBias),
    explanation: r.explanation,
    ...Object.fromEntries(Object.entries(r.scores).map(([k, v]) => [`score_${k}`, v.toFixed(3)])),
  };
}

async function pairwiseRow(cj: Extract<CriteriaJson, { mode: 'pairwise' }>, row: CsvRow, evaluator: EvaluatorId): Promise<CsvRow> {
  const { responseColumns, responses, context } = pairwiseRowToInputs(row);
  const res = await runPairwise({ responses, context, criteria: cj.criteria, expectedRanks: responses.map(() => null), evaluator });
  const ranking = [...res.rows].sort((a, b) => a.rank - b.rank).map((r) => `${responseColumns[r.responseIndex]}(${r.rank})`);
  return {
    ...row,
    ranking: ranking.join(' > '),
    winner: responseColumns[[...res.rows].sort((a, b) => a.rank - b.rank)[0].responseIndex],
    positional_bias_pairs: String(res.summary.positionalBias),
    explanations: res.pairs
      .map((p) => `${responseColumns[p.pair[0]]} vs ${responseColumns[p.pair[1]]}: ${p.explanation}`)
      .join(' | '),
  };
}
