// Orchestration of the design's processes. Each pipeline emits typed events so the UI can
// show every intermediate representation as it is produced (generative steps marked ~).
import * as agents from './agents.js';
import { checkScript, explainScript } from '../public/shared/dsl.js';
import { extractProvenance } from '../public/shared/provenance.js';
import { executePython } from './execute.js';

const MAX_REPAIRS = 4;

// ------------------------------------------------------------------ process 2 (one round)
export async function clarifyRound(body) {
  return agents.clarify(body); // model_1 generate~ → questions_1 (or clear)
}

// ------------------------------------------------------------------ process 4 (loop)
// script_1 + syntax_check_1 → [model_2 modify]~ → script_2 → [tool_2 evaluate] → … until ok
export async function repairUntilValid(tables, script, syntaxCheck, emit) {
  let attempt = 0;
  while (!syntaxCheck.ok && attempt < MAX_REPAIRS) {
    attempt++;
    emit({ type: 'status', step: 'model_2 modify', message: `Fixing ${syntaxCheck.errors.length} syntax error(s), attempt ${attempt}…` });
    script = await agents.fixSyntax({ tables, script, syntax_check: syntaxCheck });
    syntaxCheck = checkScript(script, tables); // tool_2 evaluate
    emit({ type: 'script', script, source: `model_2 modify (repair ${attempt})` });
    emit({ type: 'syntax_check', syntax_check: syntaxCheck, attempt });
  }
  return { script, syntaxCheck };
}

function finish(tables, script, syntaxCheck, emit) {
  const explanation = explainScript(script); // tool_3 translate → explanation_1
  emit({ type: 'explanation', explanation, ok: syntaxCheck.ok });
}

// ------------------------------------------------------------------ process 3 (+ 4)
export async function synthesize(body, emit) {
  const { tables } = body;
  emit({ type: 'status', step: 'model_1 generate', message: 'Summarizing your intent…' });
  const intent = await agents.summarizeIntent(body); // model_1 generate~ → intent_1
  emit({ type: 'intent', intent });

  emit({ type: 'status', step: 'model_2 decompose', message: 'Planning steps…' });
  const plan = await agents.planSteps({ tables, intent }); // model_2 decompose~ → plan_1
  emit({ type: 'plan', plan });

  emit({ type: 'status', step: 'model_2 translate', message: 'Writing the DSL script…' });
  let script = await agents.writeScript({ tables, intent, plan }); // model_2 translate~ → script_1
  emit({ type: 'script', script, source: 'model_2 translate' });

  let syntaxCheck = checkScript(script, tables); // tool_2 evaluate → syntax_check_1
  emit({ type: 'syntax_check', syntax_check: syntaxCheck, attempt: 0 });
  ({ script, syntaxCheck } = await repairUntilValid(tables, script, syntaxCheck, emit)); // process 4
  finish(tables, script, syntaxCheck, emit);
}

// ------------------------------------------------------------------ processes 5 and 6 (one round each)
export async function revise(body, emit) {
  const { tables, script, mode } = body;
  emit({ type: 'status', step: 'model_3 modify', message: mode === 'explanation' ? 'Revising the script from your edited steps…' : 'Revising the script from your feedback…' });
  const next = mode === 'explanation'
    ? await agents.reviseFromExplanation({ tables, script, explanation: body.explanation }) // P5 model_3 modify~
    : await agents.reviseFromFeedback({ tables, script, explanation: body.explanation, feedback: body.feedback }); // P6 model_3 modify~
  emit({ type: 'script', script: next, source: `model_3 modify (${mode})` });
  // validate the generative output; if invalid, process 4 repairs it
  let syntaxCheck = checkScript(next, tables);
  emit({ type: 'syntax_check', syntax_check: syntaxCheck, attempt: 0 });
  let fixed = next;
  ({ script: fixed, syntaxCheck } = await repairUntilValid(tables, next, syntaxCheck, emit));
  finish(tables, fixed, syntaxCheck, emit); // tool_3 translate → explanation_1
}

// ------------------------------------------------------------------ process 4 on demand (retry)
export async function repair(body, emit) {
  const { tables, script } = body;
  const sc = checkScript(script, tables);
  const res = await repairUntilValid(tables, script, sc, emit);
  finish(tables, res.script, res.syntaxCheck, emit);
}

// ------------------------------------------------------------------ process 7
export async function run(body, emit) {
  const { tables, script } = body;
  const sc = checkScript(script, tables);
  if (!sc.ok) throw new Error('The script does not pass the syntax check; fix it before running.');
  emit({ type: 'status', step: 'model_2 translate', message: 'Generating Python…' });
  const python = await agents.toPython({ tables, script }); // model_2 translate~ → python_code_1
  emit({ type: 'python_code', python_code: python });

  emit({ type: 'status', step: 'tool_4 execute', message: 'Executing on copies of the original tables…' });
  const exec = await executePython(python, tables); // tool_4 execute → result_tables_1
  emit({ type: 'result_tables', ok: exec.ok, error: exec.error, stdout: exec.stdout, result_tables: exec.tables });

  const provenance = extractProvenance(exec.tables); // tool_5 extract → provenance_1
  emit({ type: 'provenance', provenance });
}
