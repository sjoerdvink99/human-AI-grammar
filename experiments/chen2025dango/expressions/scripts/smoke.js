// Live smoke test against a running server (npm start) using the real model provider.
// Usage: node scripts/smoke.js [http://localhost:5173]
import { SAMPLE_TABLES as tables } from '../public/samples.js';

const base = process.argv[2] ?? 'http://localhost:5173';
const post = async (p, body) => {
  const t0 = Date.now();
  const r = await fetch(`${base}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  console.log(`— ${p} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  if (!r.ok) throw new Error(`${p}: ${j.error}`);
  return j;
};

const demo = {
  name: 'customers',
  columns: tables[0].columns.map((name, id) => ({ id, name })),
  rows: tables[0].rows.map((cells, id) => ({ id, cells: [...cells] })),
};
demo.rows[2].cells[2] = 'NL';           // demonstrate: normalize country code
demo.rows.splice(6, 1);                 // demonstrate: remove duplicate customer
const { tableDiffs } = await post('diffs', { tables, demoTables: [demo] });
console.log(tableDiffs);
const ctx = { tables, tableDiffs, chatInstruction: 'Clean customers like I showed, then compute total revenue per country from the orders.', chatHistory: [] };
const { questions } = await post('clarify', ctx);
console.log(JSON.stringify(questions, null, 1));
const answers = questions.map((q) => ({ id: q.id, question: q.question, answer: q.options[0] ?? 'your choice' }));
ctx.chatHistory = (await post('compose', { chatHistory: [], answers })).chatHistory;
const { intent } = await post('intent', ctx);
console.log(intent);
const { plan } = await post('plan', { tables, intent });
console.log(plan.steps.map((s) => s.goal));
let { script } = await post('script', { tables, plan });
console.log(script);
let { syntaxCheck } = await post('check', { tables, script });
for (let i = 0; i < 3 && !syntaxCheck.ok; i++) {
  console.log('errors', syntaxCheck.errors);
  ({ script } = await post('repair', { tables, script, syntaxCheck }));
  ({ syntaxCheck } = await post('check', { tables, script }));
}
console.log('syntax', syntaxCheck);
const { explanation } = await post('explain', { script });
console.log(explanation.map((e) => e.text).join('\n'));
({ script } = await post('revise', { mode: 'feedback', tables, script, explanation, feedback: 'Sort the result by revenue, highest first.' }));
console.log(script);
const { pythonCode } = await post('python', { tables, script });
console.log(pythonCode);
const ex = await post('execute', { tables, script, pythonCode });
console.log(ex.ok, ex.error, JSON.stringify(ex.resultTables.at(-1)));
const { provenance } = await post('provenance', { tables, script, resultTables: ex.resultTables });
console.log(provenance.edges.map((e) => `${e.from} -${e.op}-> ${e.to}`).join('\n'));
