// One function per [model …] operation in design.json. Each prompt is built only from the
// representations present in the state that precedes the operation.
import { callModel } from './model.js';

const SYSTEM =
  'You assist university students who are authoring worked-out examples for learning SQL and ' +
  'database programming. Write concise, concrete, student-friendly English. Respond only with the requested JSON.';

const str = { type: 'string' };
const strArr = { type: 'array', items: str };

export class ValidationError extends Error {}

function requireText(value, name, max = 4000) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError(`${name} is required`);
  if (value.length > max) throw new ValidationError(`${name} is too long`);
  return value.trim();
}

function cleanList(list, name, min = 1) {
  if (!Array.isArray(list)) throw new ValidationError(`model returned no ${name}`);
  const items = [...new Set(list.filter((s) => typeof s === 'string').map((s) => s.trim()).filter(Boolean))];
  if (items.length < min) throw new ValidationError(`model returned too few ${name}`);
  return items;
}

// P1.1  (topics_1) -> [model generate]~ -> (context_candidates_1)*
export async function generateContextCandidates({ topics }) {
  topics = requireText(topics, 'topics', 500);
  const out = await callModel({
    operation: 'generateContextCandidates',
    system: SYSTEM,
    schema: { type: 'object', properties: { candidates: { ...strArr, minItems: 3, maxItems: 3 } }, required: ['candidates'] },
    prompt:
      `A student wants to create a worked-out SQL example that covers these database topics:\n${topics}\n\n` +
      'Suggest exactly 3 distinct, realistic real-world scenarios (problem contexts) that could frame such a ' +
      'database problem. Each scenario is 2–3 sentences: who keeps the data, what entities are recorded, and why ' +
      'they would query it. Do not write the problem statement or any SQL.',
  });
  return { contextCandidates: cleanList(out.candidates, 'context candidates', 1).slice(0, 3) };
}

const contextFeedbackSchema = {
  type: 'object',
  properties: { clarity: str, appropriateness: str, completeness: str, suggestions: strArr },
  required: ['clarity', 'appropriateness', 'completeness', 'suggestions'],
};

// P1.3 / P3  (context) -> [model evaluate]~ -> (context_feedback)
export async function evaluateContext({ context }) {
  context = requireText(context, 'context');
  const out = await callModel({
    operation: 'evaluateContext',
    system: SYSTEM,
    schema: contextFeedbackSchema,
    prompt:
      'Evaluate this problem context (a real-world scenario that will frame a database programming exercise).\n\n' +
      `PROBLEM CONTEXT:\n${context}\n\n` +
      'Comment in one or two sentences each on its clarity, its appropriateness for a database exercise, and its ' +
      'completeness (are the entities and data to be stored clear?). Then give 1–4 concrete suggestions the ' +
      'student can use to revise it. Do not rewrite the context for them.',
  });
  return {
    contextFeedback: {
      clarity: String(out.clarity || ''),
      appropriateness: String(out.appropriateness || ''),
      completeness: String(out.completeness || ''),
      suggestions: cleanList(out.suggestions || [], 'suggestions', 0),
    },
  };
}

// P1.5  (context_2) -> [model generate]~ -> (problem_candidates_1)*
export async function generateProblemCandidates({ context }) {
  context = requireText(context, 'context');
  const out = await callModel({
    operation: 'generateProblemCandidates',
    system: SYSTEM,
    schema: { type: 'object', properties: { candidates: { ...strArr, minItems: 3, maxItems: 3 } }, required: ['candidates'] },
    prompt:
      `PROBLEM CONTEXT:\n${context}\n\n` +
      'Suggest exactly 3 different problem statements set in this context. Each asks the learner to write one SQL ' +
      'query that answers a concrete question about the data, in 1–3 sentences. Vary the difficulty. No SQL.',
  });
  return { problemCandidates: cleanList(out.candidates, 'problem candidates').slice(0, 3) };
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function validateTableSchemas(tables) {
  if (!Array.isArray(tables) || tables.length === 0) throw new ValidationError('at least one table is required');
  const names = new Set();
  return tables.map((t) => {
    const name = String(t?.name || '').trim();
    if (!IDENT.test(name)) throw new ValidationError(`invalid table name "${name}"`);
    if (names.has(name.toLowerCase())) throw new ValidationError(`duplicate table "${name}"`);
    names.add(name.toLowerCase());
    if (!Array.isArray(t.columns) || t.columns.length === 0) throw new ValidationError(`table ${name} has no columns`);
    const cols = new Set();
    const columns = t.columns.map((c) => {
      const cname = String(c?.name || '').trim();
      if (!IDENT.test(cname)) throw new ValidationError(`invalid column name "${cname}" in ${name}`);
      if (cols.has(cname.toLowerCase())) throw new ValidationError(`duplicate column "${cname}" in ${name}`);
      cols.add(cname.toLowerCase());
      const type = String(c?.type || '').trim().toUpperCase();
      if (!type) throw new ValidationError(`column ${name}.${cname} needs a type`);
      return { name: cname, type, constraint: String(c?.constraint || '').trim() };
    });
    return { name, columns };
  });
}

const tableSchemaSchema = {
  type: 'object',
  properties: {
    tables: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          name: str,
          columns: {
            type: 'array',
            items: { type: 'object', properties: { name: str, type: str, constraint: str }, required: ['name', 'type', 'constraint'] },
          },
        },
        required: ['name', 'columns'],
      },
    },
  },
  required: ['tables'],
};

// P1.8  (context_2 + problem_description_2) -> [model generate]~ -> (table_schemas_1)*
export async function generateTableSchemas({ context, problemDescription }) {
  context = requireText(context, 'context');
  problemDescription = requireText(problemDescription, 'problem description');
  const out = await callModel({
    operation: 'generateTableSchemas',
    system: SYSTEM,
    schema: tableSchemaSchema,
    prompt:
      `PROBLEM CONTEXT:\n${context}\n\nPROBLEM DESCRIPTION:\n${problemDescription}\n\n` +
      'Design the database tables needed to solve this problem (2–4 tables). Use snake_case names, standard SQL ' +
      'types (INTEGER, TEXT, VARCHAR(n), DATE, DECIMAL(p,s), BOOLEAN), and put PRIMARY KEY / NOT NULL / ' +
      'REFERENCES table(column) in "constraint" (empty string if none). Do not write the solution query.',
  });
  return { tableSchemas: validateTableSchemas(out.tables) };
}

export function validateSampleTables(samples, schemas) {
  if (!Array.isArray(samples)) throw new ValidationError('model returned no sample tables');
  return schemas.map((schema) => {
    const s = samples.find((x) => String(x?.table || '').toLowerCase() === schema.name.toLowerCase());
    if (!s) throw new ValidationError(`no sample data for table ${schema.name}`);
    const columns = schema.columns.map((c) => c.name);
    const given = (s.columns || []).map((c) => String(c).toLowerCase());
    const idx = columns.map((c) => given.indexOf(c.toLowerCase()));
    if (idx.some((i) => i < 0)) throw new ValidationError(`sample data for ${schema.name} does not match its columns`);
    const rows = (s.rows || [])
      .filter((r) => Array.isArray(r))
      .map((r) => idx.map((i) => (r[i] === null || r[i] === undefined ? 'NULL' : String(r[i]))));
    if (rows.length === 0) throw new ValidationError(`sample data for ${schema.name} has no rows`);
    return { table: schema.name, columns, rows };
  });
}

// P1.10  (context_2 + problem_description_2 + table_schemas_2) -> [model generate]~ -> (sample_tables_1)*
export async function generateSampleTables({ context, problemDescription, tableSchemas }) {
  context = requireText(context, 'context');
  problemDescription = requireText(problemDescription, 'problem description');
  const schemas = validateTableSchemas(tableSchemas);
  const out = await callModel({
    operation: 'generateSampleTables',
    system: SYSTEM,
    schema: {
      type: 'object',
      properties: {
        tables: {
          type: 'array',
          items: {
            type: 'object',
            properties: { table: str, columns: strArr, rows: { type: 'array', items: strArr } },
            required: ['table', 'columns', 'rows'],
          },
        },
      },
      required: ['tables'],
    },
    prompt:
      `PROBLEM CONTEXT:\n${context}\n\nPROBLEM DESCRIPTION:\n${problemDescription}\n\n` +
      `TABLE SCHEMAS (JSON):\n${JSON.stringify(schemas)}\n\n` +
      'Fill every table with 5–8 rows of realistic dummy data that fits the context and makes the problem ' +
      'interesting to solve (include cases the query must handle, e.g. rows that should be excluded). Use exactly ' +
      'the table and column names above, in the same column order. Every value is a string; write NULL for nulls. ' +
      'Foreign keys must reference existing rows.',
  });
  return { sampleTables: validateSampleTables(out.tables, schemas) };
}

const codeFeedbackSchema = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['accepted', 'needs_revision'] },
    correctness: str,
    logic: str,
    structure: str,
    issues: strArr,
  },
  required: ['verdict', 'correctness', 'logic', 'structure', 'issues'],
};

function formatTables(schemas, samples) {
  return schemas
    .map((t) => {
      const cols = t.columns.map((c) => `${c.name} ${c.type}${c.constraint ? ' ' + c.constraint : ''}`).join(', ');
      const s = (samples || []).find((x) => x.table === t.name);
      const rows = s ? '\n  ' + [s.columns.join(' | '), ...s.rows.map((r) => r.join(' | '))].join('\n  ') : '';
      return `${t.name}(${cols})${rows}`;
    })
    .join('\n\n');
}

// P1.12  (context_2 + problem_description_2 + table_schemas_2 + sample_tables_1 + sql_solution_1) -> [model evaluate]~
// P4     (context_2 + problem_description_2 + sql_solution_2) -> [model evaluate]~   (recheck: no tables in state)
export async function evaluateSql({ context, problemDescription, sqlSolution, tableSchemas, sampleTables, recheck }) {
  context = requireText(context, 'context');
  problemDescription = requireText(problemDescription, 'problem description');
  sqlSolution = requireText(sqlSolution, 'SQL solution', 8000);
  const tablesPart = recheck
    ? ''
    : `TABLES AND SAMPLE DATA:\n${formatTables(validateTableSchemas(tableSchemas), sampleTables)}\n\n`;
  const out = await callModel({
    operation: 'evaluateSql',
    system: SYSTEM,
    schema: codeFeedbackSchema,
    prompt:
      `PROBLEM CONTEXT:\n${context}\n\nPROBLEM DESCRIPTION:\n${problemDescription}\n\n${tablesPart}` +
      `STUDENT SQL SOLUTION:\n${sqlSolution}\n\n` +
      'Check the student\'s query. Comment briefly on its correctness (does it answer the problem and run?), its ' +
      'logic, and its structure/readability. List each concrete issue with a suggested correction in "issues" ' +
      '(empty if none). Do not rewrite the whole query. verdict is "accepted" only if the query correctly solves ' +
      'the problem.',
  });
  return {
    codeFeedback: {
      verdict: out.verdict === 'accepted' ? 'accepted' : 'needs_revision',
      correctness: String(out.correctness || ''),
      logic: String(out.logic || ''),
      structure: String(out.structure || ''),
      issues: cleanList(out.issues || [], 'issues', 0),
    },
  };
}
