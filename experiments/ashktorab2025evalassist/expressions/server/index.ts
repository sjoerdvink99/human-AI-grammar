import express, { type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { RunEvent } from '../shared/types.ts';
import { isEvaluatorId } from '../shared/types.ts';
import {
  parseCriteriaJson,
  validateDirectCriteria,
  validatePairwiseCriteria,
} from '../shared/tools.ts';
import { runDirect, runPairwise } from './pipeline.ts';
import { executeBulk } from './bulk.ts';
import { EXAMPLE_CASES } from './examples.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

/** Stream NDJSON RunEvents; the final event is `results` or `error`. */
async function stream(res: Response, run: (emit: (e: RunEvent) => void) => Promise<unknown>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  const emit = (e: RunEvent) => res.write(JSON.stringify(e) + '\n');
  try {
    const value = await run(emit);
    emit({ type: 'results', value });
  } catch (e) {
    emit({ type: 'error', message: (e as Error).message });
  }
  res.end();
}

const bad = (res: Response, message: string) => res.status(400).json({ error: message });

app.get('/api/examples', (_req, res) => res.json(EXAMPLE_CASES));

app.post('/api/direct/run', (req, res) => {
  const { responses, context, criteria, expected, evaluator } = req.body ?? {};
  if (!Array.isArray(responses) || responses.length === 0 || responses.some((r) => typeof r !== 'string' || !r.trim()))
    return bad(res, 'Provide at least one non-empty response.');
  const errs = criteria ? validateDirectCriteria(criteria) : ['Missing criteria.'];
  if (errs.length) return bad(res, errs.join(' '));
  if (!isEvaluatorId(evaluator)) return bad(res, 'Unknown evaluator.');
  const names = new Set(criteria.options.map((o: { name: string }) => o.name));
  const exp = responses.map((_: string, i: number) => (names.has(expected?.[i]) ? expected[i] : null));
  stream(res, (emit) => runDirect({ responses, context: context ?? [], criteria, expected: exp, evaluator }, emit));
});

app.post('/api/pairwise/run', (req, res) => {
  const { responses, context, criteria, expectedRanks, evaluator } = req.body ?? {};
  if (!Array.isArray(responses) || responses.length < 2 || responses.some((r) => typeof r !== 'string' || !r.trim()))
    return bad(res, 'Provide at least two non-empty responses.');
  if (responses.length > 6) return bad(res, 'At most 6 responses (15 pairs) per pairwise run.');
  const errs = criteria ? validatePairwiseCriteria(criteria) : ['Missing criteria.'];
  if (errs.length) return bad(res, errs.join(' '));
  if (!isEvaluatorId(evaluator)) return bad(res, 'Unknown evaluator.');
  const ranks = responses.map((_: string, i: number) => {
    const v = Number(expectedRanks?.[i]);
    return Number.isInteger(v) && v >= 1 && v <= responses.length ? v : null;
  });
  stream(res, (emit) => runPairwise({ responses, context: context ?? [], criteria, expectedRanks: ranks, evaluator }, emit));
});

app.post('/api/bulk/execute', (req, res) => {
  const { criteriaJson, rows, evaluator } = req.body ?? {};
  let cj;
  try {
    cj = parseCriteriaJson(criteriaJson);
  } catch (e) {
    return bad(res, (e as Error).message);
  }
  if (!Array.isArray(rows)) return bad(res, 'rows must be an array.');
  if (!isEvaluatorId(evaluator)) return bad(res, 'Unknown evaluator.');
  stream(res, (emit) => executeBulk(cj, rows, evaluator, emit));
});

const dist = join(import.meta.dirname, '..', 'dist');
if (process.env.NODE_ENV === 'production' && existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
