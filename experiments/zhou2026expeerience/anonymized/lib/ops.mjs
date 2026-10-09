// One function per [model …] operation in design.json. Each builds its prompt only from the
// representations in the state preceding that step, and validates the output it returns.
import { callModel } from './model.mjs';

const SYSTEM = 'You are a careful research-methods assistant helping a person plan an empirical study. ' +
  'Answer only with the requested JSON. Be concrete and concise.';

const str = (v, name, max = 4000) => {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${name} is required`);
  return v.trim().slice(0, max);
};
export class ValidationError extends Error { constructor(m) { super(m); this.status = 400; } }

function cleanList(items, { min, max, name }) {
  if (!Array.isArray(items)) throw new Error(`Model output ${name} is not a list`);
  const out = [...new Set(items.filter(s => typeof s === 'string').map(s => s.trim()).filter(Boolean))].slice(0, max);
  if (out.length < min) throw new Error(`Model returned too few ${name} (${out.length})`);
  return out;
}

const VAR_ROLES = ['independent', 'dependent', 'control', 'moderator', 'mediator', 'identifier'];
const VAR_TYPES = ['numeric', 'categorical', 'ordinal', 'binary', 'text', 'datetime'];

export function validateVariables(vars) {
  if (!Array.isArray(vars) || !vars.length) throw new ValidationError('At least one variable is required');
  const seen = new Set();
  return vars.map((v, i) => {
    const name = String(v?.name ?? '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (!name) throw new ValidationError(`Variable ${i + 1} has no name`);
    if (seen.has(name)) throw new ValidationError(`Duplicate variable name "${name}"`);
    seen.add(name);
    return {
      name,
      role: VAR_ROLES.includes(v.role) ? v.role : 'control',
      type: VAR_TYPES.includes(v.type) ? v.type : 'numeric',
      description: String(v.description ?? '').trim(),
      values: String(v.values ?? '').trim(),
    };
  });
}

// Datasets must use exactly the variables (r7_2) as columns, in that order.
export function validateDatasets(datasets, variables) {
  const names = variables.map(v => v.name);
  if (!Array.isArray(datasets)) throw new Error('Model output datasets is not a list');
  const out = [];
  for (const d of datasets) {
    if (!d || !Array.isArray(d.columns) || !Array.isArray(d.rows)) continue;
    const idx = names.map(n => d.columns.indexOf(n));
    if (idx.some(i => i < 0)) continue; // missing a variable column → reject this dataset
    const rows = d.rows
      .filter(r => Array.isArray(r))
      .map(r => idx.map(i => (r[i] === undefined || r[i] === null ? null : r[i])))
      .slice(0, 50);
    if (rows.length < 3) continue;
    out.push({ name: String(d.name || `dataset_${out.length + 1}`).trim(), scenario: String(d.scenario || '').trim(), columns: names, rows });
  }
  if (!out.length) throw new Error('No generated dataset matched the variable columns');
  return out;
}

// (r1_1) -> [model generate]~ -> (r2_1)*
export async function generateQuestions({ r1 }) {
  const topic = str(r1, 'Topic');
  const res = await callModel({
    system: SYSTEM,
    prompt: `A person wants to study the following topic or interest:\n"""${topic}"""\n\n` +
      'Propose 5 distinct, answerable empirical research questions about it. Each should name a population, ' +
      'an exposure or predictor, and an outcome that could be measured. One sentence each.',
    schema: { type: 'object', properties: { questions: { type: 'array', items: { type: 'string' } } }, required: ['questions'] },
  });
  return { r2: cleanList(res.questions, { min: 2, max: 8, name: 'questions' }) };
}

// (r3) -> [model evaluate]~ -> (r3) + (r4)   — processes 1 and 3
export async function evaluateQuestion({ r3 }) {
  const q = str(r3, 'Research question');
  const res = await callModel({
    system: SYSTEM,
    prompt: `Critique this research question:\n"""${q}"""\n\n` +
      'Comment briefly on clarity, scope, measurability, feasibility and novelty. ' +
      'End with one concrete suggestion for how to reword it. Plain prose, under 180 words.',
    schema: { type: 'object', properties: { critique: { type: 'string' } }, required: ['critique'] },
  });
  return { r4: str(res.critique, 'Model critique') };
}

// (r3_2) -> [model generate]~ -> (r3_2) + (r5_1)*
export async function generateHypotheses({ r3 }) {
  const q = str(r3, 'Research question');
  const res = await callModel({
    system: SYSTEM,
    prompt: `Research question:\n"""${q}"""\n\nPropose 4 distinct, falsifiable hypotheses that would answer it. ` +
      'Each one sentence, stating the expected direction of the effect.',
    schema: { type: 'object', properties: { hypotheses: { type: 'array', items: { type: 'string' } } }, required: ['hypotheses'] },
  });
  return { r5: cleanList(res.hypotheses, { min: 2, max: 8, name: 'hypotheses' }) };
}

// (r3_2) + (r6_2) -> [model generate]~ -> (r7_1)*
export async function generateVariables({ r3, r6 }) {
  const q = str(r3, 'Research question'), h = str(r6, 'Hypothesis');
  const res = await callModel({
    system: SYSTEM,
    prompt: `Research question: """${q}"""\nHypothesis: """${h}"""\n\n` +
      'List the variables needed to test this hypothesis (3 to 8). For each give a snake_case name, ' +
      `a role (${VAR_ROLES.join(', ')}), a type (${VAR_TYPES.join(', ')}), a short description including how it is measured, ` +
      'and the expected range or set of values.',
    schema: {
      type: 'object',
      properties: {
        variables: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' }, role: { type: 'string', enum: VAR_ROLES }, type: { type: 'string', enum: VAR_TYPES },
              description: { type: 'string' }, values: { type: 'string' },
            },
            required: ['name', 'role', 'type', 'description', 'values'],
          },
        },
      },
      required: ['variables'],
    },
  });
  return { r7: validateVariables(res.variables) };
}

// (r3_2) + (r6_2) + (r7_2)* -> [model generate]~ -> (r8_1: artifact tabular)*
export async function generateDatasets({ r3, r6, r7 }) {
  const q = str(r3, 'Research question'), h = str(r6, 'Hypothesis');
  const vars = validateVariables(r7);
  const res = await callModel({
    system: SYSTEM,
    prompt: `Research question: """${q}"""\nHypothesis: """${h}"""\nVariables:\n` +
      vars.map(v => `- ${v.name} (${v.role}, ${v.type}): ${v.description} [values: ${v.values}]`).join('\n') +
      '\n\nCreate 3 small mock datasets (12 rows each) that a researcher could use to think through the analysis: ' +
      'one where the hypothesis is supported, one where there is no effect, and one with a realistic complication ' +
      '(e.g. confounding, missing values, outliers). Columns must be exactly the variable names in the order listed. ' +
      'Rows are arrays of cell values (numbers, strings, booleans or null).',
    schema: {
      type: 'object',
      properties: {
        datasets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' }, scenario: { type: 'string' },
              columns: { type: 'array', items: { type: 'string' } },
              rows: { type: 'array', items: { type: 'array', items: { type: ['number', 'string', 'boolean', 'null'] } } },
            },
            required: ['name', 'scenario', 'columns', 'rows'],
          },
        },
      },
      required: ['datasets'],
    },
  });
  return { r8: validateDatasets(res.datasets, vars) };
}

// Process 1: (r3_2)+(r6_2)+(r7_2)*+(r8_1)*+(r9_1) -> [model evaluate]~ -> (r10_1)
// Process 4: (r3_2)+(r6_2)+(r9_2)                   -> [model evaluate]~ -> (r10_2)
export async function evaluateCode({ r3, r6, r9, r7, r8 }) {
  const q = str(r3, 'Research question'), h = str(r6, 'Hypothesis'), code = str(r9, 'Analysis code', 20000);
  let context = `Research question: """${q}"""\nHypothesis: """${h}"""\n`;
  if (Array.isArray(r7) && r7.length) {
    context += 'Variables:\n' + validateVariables(r7).map(v => `- ${v.name} (${v.role}, ${v.type}): ${v.description}`).join('\n') + '\n';
  }
  if (Array.isArray(r8) && r8.length) {
    context += 'Mock datasets (columns; first rows):\n' + r8.map(d =>
      `- ${d.name} (${d.scenario}): ${d.columns.join(', ')}\n  ` + d.rows.slice(0, 3).map(r => JSON.stringify(r)).join('\n  ')).join('\n') + '\n';
  }
  const res = await callModel({
    system: SYSTEM,
    prompt: context + `\nAnalysis code written by the researcher:\n\`\`\`python\n${code}\n\`\`\`\n\n` +
      'Review whether this code actually tests the hypothesis: correct variables, appropriate statistical method, ' +
      'assumptions, missing-data handling, and bugs. Refer to line numbers where useful. Do not rewrite the whole program; ' +
      'give a prioritised list of issues and suggestions in plain prose, under 250 words.',
    schema: { type: 'object', properties: { review: { type: 'string' } }, required: ['review'] },
  });
  return { r10: str(res.review, 'Model review', 8000) };
}
