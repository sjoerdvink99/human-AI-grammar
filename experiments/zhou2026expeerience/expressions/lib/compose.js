// P1.15: [tool compose] -> (worked_example_1: artifact record). Deterministic.
import { randomUUID } from 'node:crypto';
import { validateTableSchemas, validateSampleTables, validateSolutionSteps } from './validate.js';

export function composeWorkedExample({ context, problem, schemas, sampleTables, sql, steps, author }, now = new Date()) {
  const fail = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
  if (!context?.trim()) fail('missing context');
  if (!problem?.trim()) fail('missing problem description');
  if (!sql?.trim()) fail('missing SQL solution');
  let table_schemas, sample_tables, solution_steps;
  try {
    table_schemas = validateTableSchemas(schemas);
    sample_tables = validateSampleTables(sampleTables, table_schemas);
    solution_steps = validateSolutionSteps(steps);
  } catch (e) { fail(e.message); }
  const firstSentence = problem.trim().split(/(?<=[.?!])\s/)[0];
  const title = firstSentence.length > 90 ? firstSentence.slice(0, 87) + '…' : firstSentence;
  return {
    id: randomUUID(),
    title,
    author: (author || '').trim() || 'Anonymous',
    created_at: now.toISOString(),
    context: context.trim(),
    problem_description: problem.trim(),
    table_schemas,
    sample_tables,
    sql_solution: sql.trim(),
    solution_steps,
  };
}
