// One function (and one prompt) per [model op] in design.json.
// Each prompt is built only from the representations in the state preceding that step.
import { callModelJSON } from './llm.js';
import { validateTextList, validateFeedback, validateTableSchemas, validateSampleTables } from './validate.js';

const BASE = 'You help people author personalised SQL worked examples for learning SQL. ' +
  'You never use tools; you answer with a single JSON value and nothing else.';

const fmtSchemas = (schemas) => schemas.map((t) =>
  `TABLE ${t.name} -- ${t.description}\n` + t.columns.map((c) =>
    `  ${c.name} ${c.type}${c.key === 'PK' ? ' PRIMARY KEY' : ''}${c.key === 'FK' ? ` REFERENCES ${c.references}` : ''} -- ${c.description}`).join('\n')).join('\n\n');

const fmtSamples = (tables) => tables.map((t) =>
  `${t.table}:\n${t.columns.join(' | ')}\n` + t.rows.map((r) => r.map((v) => (v === null ? 'NULL' : v)).join(' | ')).join('\n')).join('\n\n');

const need = (v, name) => { if (!v || (typeof v === 'string' && !v.trim())) throw Object.assign(new Error(`missing ${name}`), { status: 400 }); };

/** P1: (topics_1) -> [model generate]~ -> (context_candidates_1)* */
export async function generateContextCandidates({ topics }) {
  need(topics, 'topics');
  return callModelJSON({
    system: BASE,
    prompt: `The learner is interested in these topics:\n"""${topics}"""\n\n` +
      'Write 3 different real-world contexts (scenarios) about these topics. Each context is one paragraph of 3-5 sentences ' +
      'describing an organisation or situation that naturally keeps relational data (entities, events, measurements) ' +
      'that someone would want to query. Do not mention SQL or tables explicitly.\n\n' +
      'Reply as JSON: {"candidates": ["...", "...", "..."]}',
    validate: (v) => validateTextList(v, 'candidates', 2),
  });
}

/** P1 & P3: (context) -> [model evaluate]~ -> (context_feedback) */
export async function evaluateContext({ context }) {
  need(context, 'context');
  return callModelJSON({
    system: BASE,
    prompt: `Evaluate this context for a SQL worked example:\n"""${context}"""\n\n` +
      'Judge: (1) is it realistic and concrete, (2) is it clear and understandable for a learner, (3) does it imply ' +
      'enough structured data (several related entities, attributes, quantities, dates) to support meaningful SQL ' +
      'queries such as joins, filters and aggregations, (4) is it free of bias or sensitive content. ' +
      'Give concise feedback as a short bullet list ("- ...") with concrete suggestions for improving the text. ' +
      'Reply as JSON: {"feedback": "- ...\\n- ..."}',
    validate: validateFeedback,
  });
}

/** P1: (context_2) -> [model generate]~ -> (problem_candidates_1)* */
export async function generateProblemCandidates({ context }) {
  need(context, 'context');
  return callModelJSON({
    system: BASE,
    prompt: `Context:\n"""${context}"""\n\n` +
      'Write 3 different data questions someone in this context would want answered with a single SQL query. ' +
      'Vary difficulty (e.g. filtering, a join, a grouped aggregation). Each problem is 1-3 sentences stating ' +
      'precisely what result is wanted (which columns, ordering, conditions). Do not include the SQL.\n\n' +
      'Reply as JSON: {"candidates": ["...", "...", "..."]}',
    validate: (v) => validateTextList(v, 'candidates', 2),
  });
}

/** P1: (context_2 + problem_description_2) -> [model generate]~ -> (table_schemas_1)* */
export async function generateTableSchemas({ context, problem }) {
  need(context, 'context'); need(problem, 'problem description');
  return callModelJSON({
    system: BASE,
    prompt: `Context:\n"""${context}"""\n\nProblem:\n"""${problem}"""\n\n` +
      'Design a small relational schema (2-4 tables) that fits the context and is sufficient to solve the problem. ' +
      'Use snake_case identifiers. Types must be one of INTEGER, REAL, DECIMAL, TEXT, VARCHAR, DATE, TIMESTAMP, BOOLEAN. ' +
      'key is "PK", "FK" or "". For FK columns set references to "table.column".\n\n' +
      'Reply as JSON: {"tables": [{"name": "...", "description": "...", "columns": [{"name": "...", "type": "INTEGER", "key": "PK", "references": "", "description": "..."}]}]}',
    validate: validateTableSchemas,
  });
}

/** P1: (context_2 + problem_description_2 + table_schemas_2*) -> [model generate]~ -> (sample_tables_1)* */
export async function generateSampleTables({ context, problem, schemas }) {
  need(context, 'context'); need(problem, 'problem description');
  const tableSchemas = validateTableSchemas(schemas);
  return callModelJSON({
    system: BASE,
    prompt: `Context:\n"""${context}"""\n\nProblem:\n"""${problem}"""\n\nSchema:\n${fmtSchemas(tableSchemas)}\n\n` +
      'Create realistic sample rows for EVERY table (5-8 rows each) consistent with the context. Keys must be ' +
      'consistent across tables (every FK value exists in the referenced table). Include data that makes the problem ' +
      'interesting (e.g. some rows that should be filtered out, ties, a NULL where sensible). Dates as YYYY-MM-DD.\n' +
      'Each row is an array of values in exactly the column order of the schema.\n\n' +
      'Reply as JSON: {"tables": [{"table": "name", "columns": ["col", ...], "rows": [[...], ...]}]}',
    validate: (v) => validateSampleTables(v, tableSchemas),
  });
}

/** P1: (context_2 + problem_description_2 + table_schemas_2* + sample_tables_1* + sql_solution_1) -> [model evaluate]~ -> (code_feedback_1) */
export async function evaluateCodeWithData({ context, problem, schemas, sampleTables, sql }) {
  need(context, 'context'); need(problem, 'problem description'); need(sql, 'SQL solution');
  return callModelJSON({
    system: BASE,
    prompt: `Context:\n"""${context}"""\n\nProblem:\n"""${problem}"""\n\nSchema:\n${fmtSchemas(schemas || [])}\n\n` +
      `Sample data:\n${fmtSamples(sampleTables || [])}\n\nThe author's SQL solution:\n\`\`\`sql\n${sql}\n\`\`\`\n\n` +
      'Review the SQL as a solution for a worked example. Check: syntax; whether it uses tables and columns that exist ' +
      'in the schema; whether it answers exactly what the problem asks; what it would return on the sample data and ' +
      'whether that is the intended result; edge cases (NULLs, duplicates, ties); readability. Do NOT rewrite the whole ' +
      'query; point out issues and hint at fixes. Concise bullet list ("- ...").\n\n' +
      'Reply as JSON: {"feedback": "- ...\\n- ..."}',
    validate: validateFeedback,
  });
}

/** P4: (context_2 + problem_description_2 + sql_solution_2) -> [model evaluate]~ -> (code_feedback_2) */
export async function evaluateCode({ context, problem, sql }) {
  need(context, 'context'); need(problem, 'problem description'); need(sql, 'SQL solution');
  return callModelJSON({
    system: BASE,
    prompt: `Context:\n"""${context}"""\n\nProblem:\n"""${problem}"""\n\nThe author's revised SQL solution:\n\`\`\`sql\n${sql}\n\`\`\`\n\n` +
      'Review this SQL again as a solution to the problem. Check syntax, whether it answers exactly what is asked, ' +
      'edge cases and readability. Do NOT rewrite the whole query; point out remaining issues and hint at fixes, or ' +
      'say clearly that it looks correct. Concise bullet list ("- ...").\n\n' +
      'Reply as JSON: {"feedback": "- ...\\n- ..."}',
    validate: validateFeedback,
  });
}
