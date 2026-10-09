// P1.15  [tool compose] -> (worked_example_1: artifact record)
import { ValidationError, validateTableSchemas } from './operations.js';

export const normalizeSql = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

export function validateSolutionSteps(steps, sqlSolution) {
  if (!Array.isArray(steps) || steps.length === 0) throw new ValidationError('add at least one solution step');
  const sql = normalizeSql(sqlSolution);
  return steps.map((s, i) => {
    const explanation = String(s?.explanation || '').trim();
    const snippet = String(s?.snippet || '').trim();
    if (!explanation) throw new ValidationError(`step ${i + 1} needs an explanation`);
    if (!snippet) throw new ValidationError(`step ${i + 1} needs a code snippet`);
    if (!sql.includes(normalizeSql(snippet)))
      throw new ValidationError(`step ${i + 1}: the snippet must be part of your SQL solution`);
    return { explanation, snippet };
  });
}

export function composeWorkedExample(parts) {
  const req = (v, n) => {
    if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${n} is required`);
    return v.trim();
  };
  const tableSchemas = validateTableSchemas(parts.tableSchemas);
  if (!Array.isArray(parts.sampleTables) || parts.sampleTables.length === 0)
    throw new ValidationError('sample tables are required');
  const sqlSolution = req(parts.sqlSolution, 'SQL solution');
  return {
    id: `we_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    author: String(parts.author || 'anonymous').trim().slice(0, 60) || 'anonymous',
    topics: req(parts.topics, 'topics'),
    context: req(parts.context, 'context'),
    problemDescription: req(parts.problemDescription, 'problem description'),
    tableSchemas,
    sampleTables: parts.sampleTables,
    sqlSolution,
    solutionSteps: validateSolutionSteps(parts.solutionSteps, sqlSolution),
  };
}
