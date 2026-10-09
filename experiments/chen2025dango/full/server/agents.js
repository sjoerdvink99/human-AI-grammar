// One function per model operation in the design. Each prompt is built only from the
// representations in the state that precedes the operation.
//   model_1 = analysis agent     (clarify: generate questions; summarize: generate intent)
//   model_2 = synthesis agent    (decompose plan; translate plan → DSL; modify DSL on syntax errors; translate DSL → Python)
//   model_3 = explanation agent  (modify DSL from edited explanation or chat feedback)
import { callModel } from './model.js';
import { dslReference } from '../public/shared/dsl.js';

const SAMPLE_ROWS = 12;

/** tables_1 as context: schema, row count and the first rows of each table. */
export function describeTables(tables) {
  return tables.map((t) => {
    const types = t.columns.map((_, i) => {
      const vals = t.rows.map((r) => r[i]).filter((v) => v !== null && v !== '');
      return vals.length && vals.every((v) => typeof v === 'number') ? 'number' : 'text';
    });
    const head = t.rows.slice(0, SAMPLE_ROWS).map((r) => JSON.stringify(r)).join('\n');
    return `Table ${t.name} (${t.rows.length} rows)\nColumns: ${t.columns.map((c, i) => `"${c}" (${types[i]})`).join(', ')}\nFirst rows:\n${head}`;
  }).join('\n\n');
}

const fmtDiffs = (diffs) => (diffs?.length ? diffs.map((d) => JSON.stringify(d)).join('\n') : '(no demonstration)');
const fmtHistory = (h) => (h?.length ? h.map((m) => `${m.role === 'user' ? 'User' : 'System'}: ${m.text}`).join('\n') : '(empty)');

const ANALYSIS_SYSTEM = `You are the analysis agent of a data-wrangling assistant. Users describe what they want
done to one or more tables, by demonstrating edits on the tables (recorded as table diffs) and/or by
writing chat requests. You interpret their intent precisely. Row and column positions in diffs are 0-based.
Answer only with the requested JSON.`;

// ------------------------------------------------------------------ process 2: model_1 generate → questions_1
export async function clarify({ tables, table_diffs, chat_instruction, chat_history }) {
  const prompt = `Input tables:
${describeTables(tables)}

Demonstrated edits (table diffs):
${fmtDiffs(table_diffs)}

Chat request:
${chat_instruction || '(none)'}

Conversation so far:
${fmtHistory(chat_history)}

Decide whether the user's wrangling intent is clear enough to write a script that generalizes to all rows.
Look for genuine ambiguity: which rows a demonstrated edit should apply to (only this row, or all rows
matching some condition), which key joins tables, what to do with missing or unmatched values, which
aggregation, how to name outputs, what order. Do not ask about things already answered in the conversation.
If the intent is clear, return {"clear": true, "questions": []}.
Otherwise return clear=false and 1–3 multiple-choice questions, each with 2–4 short concrete options
(the most likely interpretation first). Every question allows a custom answer as well.`;
  const res = await callModel({
    role: 'model_1 generate (questions)', system: ANALYSIS_SYSTEM, prompt,
    schema: {
      type: 'object', required: ['clear', 'questions'], additionalProperties: false,
      properties: {
        clear: { type: 'boolean' },
        questions: {
          type: 'array', maxItems: 3,
          items: { type: 'object', required: ['question', 'options'], additionalProperties: false,
            properties: { question: { type: 'string' }, options: { type: 'array', minItems: 2, maxItems: 4, items: { type: 'string' } } } },
        },
      },
    },
  });
  // validate questions_1: multiple-choice records
  const questions = (Array.isArray(res.questions) ? res.questions : [])
    .filter((q) => q && typeof q.question === 'string' && Array.isArray(q.options))
    .slice(0, 3)
    .map((q, i) => ({ id: `q${i + 1}`, question: q.question.trim(), options: q.options.map(String).filter(Boolean).slice(0, 4), allow_custom: true }))
    .filter((q) => q.question && q.options.length >= 2);
  return { clear: !!res.clear || questions.length === 0, questions: res.clear ? [] : questions };
}

// ------------------------------------------------------------------ process 3: model_1 generate → intent_1
export async function summarizeIntent({ tables, table_diffs, chat_instruction, chat_history }) {
  const prompt = `Input tables:
${describeTables(tables)}

Demonstrated edits (table diffs):
${fmtDiffs(table_diffs)}

Chat request:
${chat_instruction || '(none)'}

Conversation so far (including clarifying questions and answers):
${fmtHistory(chat_history)}

Summarize, in a short paragraph, exactly what the user wants done to the tables: which tables are involved,
the transformations generalized from the demonstration, conditions, keys, ordering and the expected output
table(s) with their names. Use the exact table and column names. Do not write code.`;
  const res = await callModel({
    role: 'model_1 generate (intent)', system: ANALYSIS_SYSTEM, prompt,
    schema: { type: 'object', required: ['intent'], additionalProperties: false, properties: { intent: { type: 'string' } } },
  });
  const intent = String(res.intent || '').trim();
  if (!intent) throw new Error('model_1 returned an empty intent');
  return intent;
}

const SYNTHESIS_SYSTEM = `You are the synthesis agent of a data-wrangling assistant. You turn a user's intent into a
script in the wrangling DSL below. Use only these operations and exact table/column names.

${dslReference()}

Answer only with the requested JSON.`;

// ------------------------------------------------------------------ process 3: model_2 decompose → plan_1
export async function planSteps({ tables, intent }) {
  const prompt = `Input tables:
${describeTables(tables)}

Intent:
${intent}

Decompose the intent into an ordered step-by-step plan. Each step uses exactly one DSL operation.
Give for each step the operation name, the input table(s), the output table name, and a one-sentence description.`;
  const res = await callModel({
    role: 'model_2 decompose (plan)', system: SYNTHESIS_SYSTEM, prompt,
    schema: {
      type: 'object', required: ['steps'], additionalProperties: false,
      properties: { steps: { type: 'array', minItems: 1, items: { type: 'object', required: ['operation', 'inputs', 'output', 'description'], additionalProperties: false,
        properties: { operation: { type: 'string' }, inputs: { type: 'array', items: { type: 'string' } }, output: { type: 'string' }, description: { type: 'string' } } } } },
    },
  });
  const steps = (res.steps || []).map((s, i) => ({ n: i + 1, operation: String(s.operation), inputs: (s.inputs || []).map(String), output: String(s.output), description: String(s.description) }));
  if (!steps.length) throw new Error('model_2 returned an empty plan');
  return { steps };
}

const scriptSchema = { type: 'object', required: ['script'], additionalProperties: false, properties: { script: { type: 'string' } } };
const cleanScript = (s) => String(s || '').replace(/^```[a-z]*\n?|```$/gim, '').trim();

// ------------------------------------------------------------------ process 3: model_2 translate → script_1
export async function writeScript({ tables, intent, plan }) {
  const prompt = `Input tables:
${describeTables(tables)}

Intent:
${intent}

Plan:
${plan.steps.map((s) => `${s.n}. [${s.operation}] ${s.inputs.join(', ')} → ${s.output}: ${s.description}`).join('\n')}

Write the DSL script implementing the plan, one command per line, no comments.`;
  const res = await callModel({ role: 'model_2 translate (DSL)', system: SYNTHESIS_SYSTEM, prompt, schema: scriptSchema });
  return cleanScript(res.script);
}

// ------------------------------------------------------------------ process 4: model_2 modify → script_2
export async function fixSyntax({ tables, script, syntax_check }) {
  const prompt = `Input tables:
${describeTables(tables)}

This DSL script was rejected by the syntax checker:
${numbered(script)}

Errors:
${syntax_check.errors.map((e) => `line ${e.line}: ${e.message}`).join('\n')}

Return the corrected full script. Keep the intended behaviour; change only what is needed to fix the errors.`;
  const res = await callModel({ role: 'model_2 modify (fix syntax)', system: SYNTHESIS_SYSTEM, prompt, schema: scriptSchema });
  return cleanScript(res.script);
}

const EXPLANATION_SYSTEM = `You are the explanation agent of a data-wrangling assistant. The user reviews a DSL script
through its step-by-step natural-language explanation and asks for corrections. You revise the DSL script so
that it does what the user now wants, changing as little as possible.

${dslReference()}

Answer only with the requested JSON.`;

// ------------------------------------------------------------------ process 5: model_3 modify → script_2 (from explanation_2)
export async function reviseFromExplanation({ tables, script, explanation }) {
  const steps = explanation.steps.map((s, i) => `${i + 1}. [${s.status}${s.line ? `, was line ${s.line}` : ''}] ${s.text}`).join('\n');
  const prompt = `Input tables:
${describeTables(tables)}

Current DSL script:
${numbered(script)}

The user edited the step-by-step explanation of this script. It now reads (status "original" = unchanged,
"edited" = the user rewrote this step, "added" = a new step, "deleted" = the user removed this step, so drop it):
${steps}

Return the full revised DSL script whose steps match this explanation, in this order.`;
  const res = await callModel({ role: 'model_3 modify (explanation edits)', system: EXPLANATION_SYSTEM, prompt, schema: scriptSchema });
  return cleanScript(res.script);
}

// ------------------------------------------------------------------ process 6: model_3 modify → script_2 (from feedback_1)
export async function reviseFromFeedback({ tables, script, explanation, feedback }) {
  const prompt = `Input tables:
${describeTables(tables)}

Current DSL script:
${numbered(script)}

Its explanation:
${explanation.steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n')}

The user's correction:
${feedback}

Return the full revised DSL script.`;
  const res = await callModel({ role: 'model_3 modify (chat feedback)', system: EXPLANATION_SYSTEM, prompt, schema: scriptSchema });
  return cleanScript(res.script);
}

// ------------------------------------------------------------------ process 7: model_2 translate → python_code_1
export async function toPython({ tables, script }) {
  const prompt = `Input table names: ${tables.map((t) => t.name).join(', ')}

DSL script:
${numbered(script)}

Translate the script into Python that calls the functions of the \`wrangle\` module. Rules:
- Start with \`from wrangle import *\`. Do not import anything else and do not read or write files.
- Load each input table you use once with \`name = load("name")\`.
- Each DSL command \`out = op(args)\` becomes \`out = op(args)\` with the same arguments
  (true/false/null become True/False/None; keyword arguments stay keyword arguments; table arguments are variables),
  immediately followed by \`save("out", out)\`.
- Keep the commands in the same order. No other logic.`;
  const res = await callModel({
    role: 'model_2 translate (Python)', system: SYNTHESIS_SYSTEM.replace('Answer only', 'The wrangle Python module has one function per DSL operation with the same name and parameters, plus load(name) and save(name, table).\nAnswer only'), prompt,
    schema: { type: 'object', required: ['python_code'], additionalProperties: false, properties: { python_code: { type: 'string' } } },
  });
  const code = String(res.python_code || '').replace(/^```[a-z]*\n?|```$/gim, '').trim();
  if (!/wrangle/.test(code)) throw new Error('model_2 returned Python that does not use the wrangle module');
  return code;
}

function numbered(script) {
  return String(script).split('\n').map((l, i) => `${String(i + 1).padStart(2)}| ${l}`).join('\n');
}
