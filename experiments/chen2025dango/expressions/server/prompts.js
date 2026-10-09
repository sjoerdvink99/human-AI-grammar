// One function per model operation in the design. Each prompt is built only from the
// representations in the state that precedes that operation.
import { callModel } from './model.js';
import { dslReference, syntaxCheck } from './dsl.js';

const MAX_PREVIEW_ROWS = 8;
const MAX_DIFFS = 60;
export const MAX_CLARIFY_ROUNDS = 3;
export const MAX_QUESTIONS = 3;

// ---------- context builders ----------

function inferType(values) {
  const vs = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
  if (vs.length === 0) return 'empty';
  if (vs.every((v) => /^-?\d+$/.test(String(v).trim()))) return 'int';
  if (vs.every((v) => /^-?\d*\.?\d+(e-?\d+)?$/i.test(String(v).trim()))) return 'float';
  if (vs.every((v) => /^\d{4}-\d{2}-\d{2}/.test(String(v)))) return 'date';
  return 'text';
}

export function describeTables(tables) {
  return (tables ?? []).map((t) => {
    const types = t.columns.map((c, i) => `${c} (${inferType(t.rows.map((r) => r[i]))})`);
    const preview = [t.columns.join(' | '), ...t.rows.slice(0, MAX_PREVIEW_ROWS).map((r) => r.map((v) => (v === null || v === undefined ? '' : String(v))).join(' | '))].join('\n');
    return `Table ${t.name} — ${t.rows.length} rows\nColumns: ${types.join(', ')}\nFirst rows:\n${preview}`;
  }).join('\n\n');
}

function describeDiffs(diffs) {
  if (!diffs?.length) return '(the user did not demonstrate any edits)';
  const shown = diffs.slice(0, MAX_DIFFS).map((d) => '- ' + JSON.stringify(d)).join('\n');
  return diffs.length > MAX_DIFFS ? `${shown}\n- … ${diffs.length - MAX_DIFFS} more edits of the same kinds` : shown;
}

function describeHistory(history) {
  if (!history?.length) return '(empty)';
  return history.map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.text}`).join('\n');
}

const DSL_BLOCK = () => `The wrangling DSL has one step per line, written  output_name = operation(arguments).
Table names are bare identifiers; column names, expressions and options are "double-quoted strings";
lists use [..] and maps use {"key": "value"}. Every step must create a NEW table name (snake_case);
never reuse an input table name or an earlier output name. Lines starting with # are comments (avoid them).
Conditions in filter use pandas DataFrame.query syntax (e.g. "price > 10 and region == 'EU'", use backticks for column names with spaces).
Expressions in derive use pandas DataFrame.eval syntax over column names (e.g. "price * quantity").
Operations:
${dslReference()}`;

// ---------- process 2: model_1 generate~ -> questions ----------

const QUESTIONS_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      maxItems: MAX_QUESTIONS,
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' }, maxItems: 4 },
          allowFreeText: { type: 'boolean' },
        },
        required: ['question', 'options', 'allowFreeText'],
      },
    },
  },
  required: ['questions'],
};

const MODEL_1_SYSTEM = `You are the conversational assistant of a data-wrangling tool. You read the user's tables,
the edits they demonstrated on copies of those tables, and the conversation, and you work out what
transformation they want. Respond only with the requested JSON.`;

export async function clarify({ tables, tableDiffs, chatInstruction, chatHistory }) {
  const rounds = (chatHistory ?? []).filter((h) => h.kind === 'question').length;
  // enforced in code, not just in the prompt: stop asking after MAX_CLARIFY_ROUNDS questions answered
  if (rounds >= MAX_CLARIFY_ROUNDS * MAX_QUESTIONS || !String(chatInstruction ?? '').trim() && !(tableDiffs?.length)) {
    return { questions: [] };
  }
  const prompt = `Tables:
${describeTables(tables)}

Edits the user demonstrated (differences between the original tables and the user's edited copies):
${describeDiffs(tableDiffs)}

Conversation so far:
${describeHistory(chatHistory)}

Current request: ${chatInstruction || '(none — infer from the demonstrated edits)'}

Decide whether the request and the demonstrations are ambiguous in a way that changes the resulting table
(e.g. which column, which rows, how to treat missing values, which join type, whether to generalize a
demonstrated edit to all rows). If so, ask at most ${MAX_QUESTIONS} short clarifying questions, each with 2-4
concrete answer options; set allowFreeText true when other answers are plausible. Do not repeat questions
already answered in the conversation. If the request is clear enough, return {"questions": []}.`;
  const out = await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt, schema: QUESTIONS_SCHEMA });
  const questions = (Array.isArray(out.questions) ? out.questions : [])
    .filter((x) => x && typeof x.question === 'string' && x.question.trim())
    .slice(0, MAX_QUESTIONS)
    .map((x, i) => ({
      id: `q${rounds + i + 1}`,
      question: x.question.trim(),
      options: (Array.isArray(x.options) ? x.options : []).map(String).filter(Boolean).slice(0, 4),
      allowFreeText: x.allowFreeText !== false || !(x.options?.length),
    }));
  return { questions };
}

// ---------- process 3: model_1 generate~ -> intent ----------

export async function generateIntent({ tables, tableDiffs, chatInstruction, chatHistory }) {
  const prompt = `Tables:
${describeTables(tables)}

Edits the user demonstrated:
${describeDiffs(tableDiffs)}

Conversation so far (including clarifications):
${describeHistory(chatHistory)}

Current request: ${chatInstruction || '(none — infer from the demonstrated edits)'}

Write the user's intent as a precise, self-contained description of the data transformation to perform:
which input tables, what happens to rows and columns, and what the final table should look like.
Generalize demonstrated edits into rules that apply to all rows. 1-4 sentences, no code.`;
  const out = await callModel({
    role: 'model_1', system: MODEL_1_SYSTEM, prompt,
    schema: { type: 'object', properties: { intent: { type: 'string' } }, required: ['intent'] },
  });
  const intent = String(out.intent ?? '').trim();
  if (!intent) throw new Error('model_1 returned an empty intent');
  return { intent };
}

// ---------- process 3: model_2 decompose~ -> plan ----------

const MODEL_2_SYSTEM = `You are the program synthesizer of a data-wrangling tool. You turn transformation intents into
step plans and programs in a small wrangling DSL, and you translate and repair those programs.
Respond only with the requested JSON.`;

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    steps: {
      type: 'array', minItems: 1,
      items: {
        type: 'object',
        properties: {
          goal: { type: 'string' },
          operation: { type: 'string' },
          inputs: { type: 'array', items: { type: 'string' } },
          output: { type: 'string' },
        },
        required: ['goal', 'operation', 'inputs', 'output'],
      },
    },
  },
  required: ['steps'],
};

export async function decomposePlan({ tables, intent }) {
  const prompt = `Tables:
${describeTables(tables)}

Intent: ${intent}

${DSL_BLOCK()}

Decompose the intent into an ordered list of atomic steps, each of which maps to exactly one DSL operation.
For each step give its goal in plain words, the DSL operation name, the input table names, and a new
snake_case output table name.`;
  const out = await callModel({ role: 'model_2', system: MODEL_2_SYSTEM, prompt, schema: PLAN_SCHEMA });
  const steps = (out.steps ?? []).filter((s) => s && s.goal).map((s) => ({
    goal: String(s.goal), operation: String(s.operation ?? ''), inputs: (s.inputs ?? []).map(String), output: String(s.output ?? ''),
  }));
  if (!steps.length) throw new Error('model_2 returned an empty plan');
  return { plan: { steps } };
}

// ---------- process 3: model_2 translate~ -> script ----------

const SCRIPT_SCHEMA = { type: 'object', properties: { script: { type: 'string' } }, required: ['script'] };

const cleanScript = (s) => String(s ?? '').replace(/^```\w*\n?|```$/gm, '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() && !l.trim().startsWith('#')).join('\n');

export async function planToScript({ tables, plan }) {
  const prompt = `Tables:
${describeTables(tables)}

Plan:
${plan.steps.map((s, i) => `${i + 1}. ${s.goal}  [${s.operation}: ${s.inputs.join(', ')} -> ${s.output}]`).join('\n')}

${DSL_BLOCK()}

Write the DSL script that implements the plan, one line per step, in order. Return only the script text in "script".`;
  const out = await callModel({ role: 'model_2', system: MODEL_2_SYSTEM, prompt, schema: SCRIPT_SCHEMA });
  return { script: cleanScript(out.script) };
}

// ---------- process 4: model_2 modify~ (repair from syntax_check) ----------

export async function repairScript({ tables, script, syntaxCheck: check }) {
  const prompt = `Tables:
${describeTables(tables)}

${DSL_BLOCK()}

This script failed the syntax check:
${script.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}

Errors:
${check.errors.map((e) => `- line ${e.line}: ${e.message}`).join('\n')}

Fix the errors while keeping the intended behavior of every step. Return the full corrected script in "script".`;
  const out = await callModel({ role: 'model_2', system: MODEL_2_SYSTEM, prompt, schema: SCRIPT_SCHEMA });
  return { script: cleanScript(out.script) };
}

// ---------- process 5 and 6: model_3 modify~ ----------

const MODEL_3_SYSTEM = `You are the script editor of a data-wrangling tool. You revise an existing DSL script so that it
matches the user's edits or feedback, changing as little as possible. Respond only with the requested JSON.`;

export async function reviseFromExplanation({ tables, script, explanation }) {
  const prompt = `Tables:
${describeTables(tables)}

${DSL_BLOCK()}

Current script:
${script.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}

The user edited the step-by-step explanation of this script. Edited steps are marked [EDITED], new steps
[NEW]; steps the user removed are absent. The explanation is now the specification:
${explanation.map((e, i) => `${i + 1}. ${e.edited ? (e.line ? '[EDITED] ' : '[NEW] ') : ''}${String(e.text).replace(/\*\*/g, '')}${e.line ? `  (was script line ${e.line})` : ''}`).join('\n')}

Rewrite the script so that it does exactly what the edited explanation says, one line per explanation step.
Keep unedited steps unchanged where possible. Return the full script in "script".`;
  const out = await callModel({ role: 'model_3', system: MODEL_3_SYSTEM, prompt, schema: SCRIPT_SCHEMA });
  return { script: cleanScript(out.script) };
}

export async function reviseFromFeedback({ tables, script, explanation, feedback }) {
  const prompt = `Tables:
${describeTables(tables)}

${DSL_BLOCK()}

Current script:
${script.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}

What the script does, step by step:
${explanation.map((e, i) => `${i + 1}. ${String(e.text).replace(/\*\*/g, '')}`).join('\n')}

User feedback: ${feedback}

Revise the script to address the feedback. Return the full script in "script".`;
  const out = await callModel({ role: 'model_3', system: MODEL_3_SYSTEM, prompt, schema: SCRIPT_SCHEMA });
  return { script: cleanScript(out.script) };
}

// ---------- process 7: model_2 translate~ -> python_code ----------

export async function scriptToPython({ tables, script }) {
  const prompt = `Tables (already loaded as pandas DataFrames in the dict \`tables\`, keyed by name; columns whose values are all numbers are numeric, other columns are strings, empty cells are None/NaN — convert types where an operation needs dates):
${describeTables(tables)}

${DSL_BLOCK()}

Script:
${script}

Translate the script into Python using pandas (imported as pd) and numpy (imported as np), which are already imported.
Rules:
- Read inputs with tables["name"]; for every DSL line assign its result to tables["<output_name>"] — one block per line, in order, preceded by a comment "# line N".
- Never modify an input DataFrame in place; use .copy() where needed.
- Do not read or write files, do not import anything else, do not print.
- Preserve the exact semantics of each DSL operation (e.g. sort uses the given order, join uses the given keys and type).
Return only the code in "python_code".`;
  const out = await callModel({
    role: 'model_2', system: MODEL_2_SYSTEM, prompt,
    schema: { type: 'object', properties: { python_code: { type: 'string' } }, required: ['python_code'] },
  });
  const code = String(out.python_code ?? '').replace(/^```\w*\n?|```$/gm, '');
  if (!code.trim()) throw new Error('model_2 returned empty Python code');
  return { pythonCode: code };
}

export { syntaxCheck };
