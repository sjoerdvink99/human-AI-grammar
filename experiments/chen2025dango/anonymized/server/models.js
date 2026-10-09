// Model steps. One prompt per operation, built only from the representations
// in the state that precedes the step in design.json.
//   model_1: task understanding (clarify, refine)
//   model_2: planning and code generation (decompose, translate, repair, instrument)
//   model_3: code editing from human edits (explanation edits, instructions)
import { callModel } from './llm.js';

// ---- rendering of representations into prompt text ----
export function describeTables(tables) {
  return tables.map((t) => {
    const sample = t.rows.slice(0, 5).map((r) => JSON.stringify(r)).join('\n');
    return `Table "${t.name}" (${t.rows.length} rows)\nColumns: ${t.columns.join(', ')}\nFirst rows:\n${sample}`;
  }).join('\n\n');
}
const describeSpecs = (specs) => specs.length
  ? specs.map((s) => `Target "${s.name}": ` + s.columns.map((c) => `${c.name} (${c.type}${c.examples.length ? `; e.g. ${c.examples.join(' | ')}` : ''})`).join(', ')).join('\n')
  : '(no target-table sketches)';

const CODE_RULES = `Code rules:
- Python 3 with pandas (imported as pd) and numpy (np) only. No file, network or plotting access.
- Define exactly: def transform(tables): ... where tables is a dict mapping table name -> pandas DataFrame.
- transform must return one pandas DataFrame (the final result).
- Before each step write a comment line exactly of the form "    # Step N: <plain-language description>" (N = 1, 2, 3 ...), one per step, in order. Do not use that comment form for anything else.
- Assign each step's result to a descriptively named variable.`;

const validateCode = (key) => (x) => {
  const code = x?.[key];
  if (typeof code !== 'string') return `missing string field "${key}"`;
  if (!/def\s+transform\s*\(\s*tables\s*\)/.test(code)) return 'code must define transform(tables)';
  if (!/#\s*Step\s+1\s*:/.test(code)) return 'code must contain "# Step N:" comments';
  return null;
};

// P2 · model_1 generate: r1 + r3 + r4 + r5 -> r6 (clarifying questions)
export function generateQuestions({ tables, outputSpecs, task, context }) {
  return callModel({
    system: 'You help a user specify a data transformation precisely. You ask short clarifying questions about ambiguities in their request.',
    prompt: `Data:\n${describeTables(tables)}\n\nTarget sketches:\n${describeSpecs(outputSpecs)}\n\nTask:\n${task}\n\nContext notes (includes earlier answers):\n${context || '(none)'}\n\n` +
      'List 1-4 clarifying questions about real ambiguities not already settled by the context notes (e.g. which column, how to treat missing values, grouping, ordering). ' +
      'For each give 2-4 likely answer options. Return {"questions":[{"id":"q1","question":"...","options":["...","..."]}]}. Return {"questions":[]} if nothing is ambiguous.',
    validate: (x) => Array.isArray(x?.questions) && x.questions.every((q) => typeof q.question === 'string' && Array.isArray(q.options)) ? null : 'need {"questions":[{id,question,options[]}]}',
  }).then((x) => x.questions.map((q, i) => ({ id: q.id || `q${i + 1}`, question: q.question, options: q.options.map(String) })));
}

// P3 · model_1 generate: r1 + r3 + r4 + r5 -> r8 (refined task)
export function generateRefinedTask({ tables, outputSpecs, task, context }) {
  return callModel({
    system: 'You restate a user\'s data-transformation request as one precise, self-contained specification.',
    prompt: `Data:\n${describeTables(tables)}\n\nTarget sketches:\n${describeSpecs(outputSpecs)}\n\nTask:\n${task}\n\nContext notes:\n${context || '(none)'}\n\n` +
      'Write the refined task: name the input tables and columns used, every decision from the context notes, and the exact output columns expected (match the target sketch when given). Return {"refinedTask":"..."}.',
    validate: (x) => typeof x?.refinedTask === 'string' && x.refinedTask.trim() ? null : 'need {"refinedTask": string}',
  }).then((x) => x.refinedTask.trim());
}

// P3 · model_2 decompose: r1 + r8 -> r9 (plan)
export function decomposePlan({ tables, refinedTask }) {
  return callModel({
    system: 'You decompose a data-transformation specification into a short sequence of pandas-sized steps.',
    prompt: `Data:\n${describeTables(tables)}\n\nSpecification:\n${refinedTask}\n\n` +
      'Return {"steps":[{"id":1,"title":"short title","description":"one sentence","inputs":["table or earlier step output"],"output":"variable_name"}]} with 2-8 steps.',
    validate: (x) => Array.isArray(x?.steps) && x.steps.length > 0 && x.steps.every((s) => s.title && s.description) ? null : 'need {"steps":[{id,title,description,inputs,output}]}',
  }).then((x) => ({ steps: x.steps.map((s, i) => ({ id: i + 1, title: String(s.title), description: String(s.description), inputs: (s.inputs || []).map(String), output: String(s.output || `step${i + 1}`) })) }));
}

// P3 · model_2 translate: r1 + r8 + r9 -> r10 (code)
export function translatePlanToCode({ tables, refinedTask, plan }) {
  return callModel({
    system: 'You write pandas code that implements a step plan exactly.',
    prompt: `Data:\n${describeTables(tables)}\n\nSpecification:\n${refinedTask}\n\nPlan:\n${plan.steps.map((s) => `${s.id}. ${s.title}: ${s.description} (inputs: ${s.inputs.join(', ')}; output: ${s.output})`).join('\n')}\n\n${CODE_RULES}\n\nOne "# Step N:" comment per plan step. Return {"code":"..."}.`,
    validate: validateCode('code'),
  }).then((x) => x.code);
}

// P4 · model_2 modify: r1 + r10 + r11 -> r10_2 (repair)
export function repairCode({ tables, code, evaluation }) {
  return callModel({
    system: 'You fix pandas code so it runs on the given data without changing what it is meant to do.',
    prompt: `Data:\n${describeTables(tables)}\n\nCode:\n${code}\n\nEvaluation (errors and warnings from running it):\n${JSON.stringify({ errors: evaluation.errors, warnings: evaluation.warnings }, null, 2)}\n\n${CODE_RULES}\n\nKeep the same steps unless a step itself is the bug. Return {"code":"..."}.`,
    validate: validateCode('code'),
  }).then((x) => x.code);
}

// P5 · model_3 modify: r1 + r10 + r12_2 -> r10_2 (code follows edited explanation)
export function codeFromExplanation({ tables, code, explanation }) {
  return callModel({
    system: 'You keep pandas code in sync with a step-by-step explanation that the user has edited. The edited explanation is the source of truth.',
    prompt: `Data:\n${describeTables(tables)}\n\nCurrent code:\n${code}\n\nEdited explanation (one step per line; steps may have been changed, added, removed or reordered):\n${explanation}\n\n${CODE_RULES}\n\nRewrite the code so that its steps match the edited explanation; change only what the edits require. Use the explanation's wording for the step comments. Return {"code":"..."}.`,
    validate: validateCode('code'),
  }).then((x) => x.code);
}

// P6 · model_3 modify: r1 + r10 + r12 + r13 -> r10_2 (code follows instruction)
export function editCodeByInstruction({ tables, code, explanation, instruction }) {
  return callModel({
    system: 'You edit pandas code according to a user instruction.',
    prompt: `Data:\n${describeTables(tables)}\n\nCurrent code:\n${code}\n\nCurrent explanation:\n${explanation}\n\nInstruction:\n${instruction}\n\n${CODE_RULES}\n\nApply the instruction with minimal changes; update the step comments to match. Return {"code":"..."}.`,
    validate: validateCode('code'),
  }).then((x) => x.code);
}

// P7 · model_2 translate: r1 + r10 -> r14 (instrumented code)
export function instrumentCode({ tables, code }) {
  return callModel({
    system: 'You instrument pandas code so every intermediate DataFrame can be inspected, without changing its behaviour.',
    prompt: `Data:\n${describeTables(tables)}\n\nCode:\n${code}\n\n` +
      'Rewrite it as def transform_traced(tables, trace): with identical logic. A function trace(name, df, inputs, step, description) is provided. ' +
      'After each step, call trace once per DataFrame that step produces: name = the variable name, df = the DataFrame, inputs = list of names of the DataFrames it was derived from ' +
      '(use the source table names, e.g. "orders", for tables taken from the tables dict, and earlier traced names otherwise), step = the step number from the "# Step N:" comment, description = that comment text. ' +
      'Do not trace source tables themselves. Trace the final returned DataFrame with name "result" (inputs = the DataFrames it came from). Return the final DataFrame. Keep the "# Step N:" comments. pandas as pd and numpy as np are available. Return {"tracedCode":"..."}.',
    validate: (x) => typeof x?.tracedCode === 'string' && /def\s+transform_traced\s*\(/.test(x.tracedCode) && /trace\(/.test(x.tracedCode) ? null : 'need {"tracedCode"} defining transform_traced(tables, trace) that calls trace(...)',
  }).then((x) => x.tracedCode);
}
