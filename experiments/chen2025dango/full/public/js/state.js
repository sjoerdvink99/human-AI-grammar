// Application state. Each field is named after a representation in design.json (without version).
export const state = {
  // process 1
  tables: [],          // tables_1        (artifact tabular)*  — never mutated after upload
  demo_tables: [],     // demo_tables_1   (artifact tabular)*  — edited copies
  events: [],          // raw edit events logged by tool_1
  table_diffs: [],     // table_diffs_1   (instruction record)*
  // process 2
  chat_instruction: '', // chat_instruction_1 (instruction language)
  chat_history: [],     // chat_history_1     (artifact language)  — what model_1 sees
  questions: [],        // questions_1        (instruction record)*
  // process 3
  intent: '',           // intent_1  (instruction language)
  plan: null,           // plan_1    (artifact record)
  script: '',           // script_1  (artifact formal)
  syntax_check: null,   // syntax_check_1 (evaluation record)
  explanation: null,    // explanation_1  (artifact language) — {steps:[{text,line,status}]}
  explanation_draft: null, // explanation_2 while the user edits steps (process 5)
  script_history: [],   // earlier rounds of script_1 (loops keep earlier versions)
  // process 7
  python_code: '',      // python_code_1 (artifact formal)
  result_tables: [],    // result_tables_1 (artifact tabular)*
  provenance: null,     // provenance_1 (artifact graph)
  table_node: null,     // table_node_1 (selection categorical)
  selected_table: null, // selected_table_1 (artifact tabular)
  // UI
  log: [],              // visible chat log (superset of chat_history: statuses, feedback, results)
  busy: null,
  activeTable: null,
  mode: 'view',
  composerMode: 'request',
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); }
export function update(patch) {
  Object.assign(state, typeof patch === 'function' ? patch(state) : patch);
  listeners.forEach((fn) => fn(state));
}
export const clone = (x) => structuredClone(x);
