// End-to-end smoke test of every model step against a running server (npm start).
import { makeHousingSample } from '../src/data/sample';
import { defaultViews } from '../src/data/load';
import { buildSystemSpec } from '../src/spec/systemSpec';
import { computeSelectionContext } from '../src/tools/selectionContext';
import { executeFunctionCalls } from '../src/tools/analysis';
import { dataContext } from '../src/tools/dataSummary';
import type { Selection } from '../src/types';

const base = process.env.BASE || 'http://localhost:8787';
const post = async (p: string, b: unknown) => {
  const t = Date.now();
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const j = await r.json();
  console.log(`\n=== ${p} (${Date.now() - t}ms)\n` + JSON.stringify(j, null, 1).slice(0, 1500));
  if (!r.ok) throw new Error(j.error);
  return j;
};
const data = makeHousingSample();
const views = defaultViews(data);
const system_spec = buildSystemSpec(data, views);
const sel: Selection = { id: 's1', viewId: 'view-2', kind: 'categories', ranges: {}, categories: { neighborhood: ['Harbor', 'Old Town'] }, mode: 'insights' };
const selection_context = computeSelectionContext(data, sel);
const ctx = { system_spec, task: 'Find what drives price and where homes are good value.', data: dataContext(data), history: [], selection_context };
const which = process.argv[2] || 'all';
const run = async (name: string, f: () => Promise<unknown>) => { if (which === 'all' || which === name) await f(); };
await Promise.all([
  run('p1', () => post('/api/tour', { system_spec })),
  run('p2', async () => {
    const { function_calls } = await post('/api/insights/functions', ctx);
    const computed_insights = executeFunctionCalls(data, sel, function_calls);
    await post('/api/insights/evaluate', { ...ctx, computed_insights });
  }),
  run('p3', async () => {
    const { insight_types } = await post('/api/questions/types', ctx);
    const { proposed_questions } = await post('/api/questions/propose', { ...ctx, insight_types });
    await post('/api/questions/insights', { ...ctx, chosen_question: proposed_questions[0] });
  }),
  run('p4', () => post('/api/qa', { system_spec, data: dataContext(data, 400), question: 'Which neighborhood has the highest price per square meter?' })),
  run('p5', async () => {
    const screenshots = [{ figure: 'fig1', title: 'Count by neighborhood — selected Harbor, Old Town', entry: 'a' }];
    const selected_history = [{ id: 'a', kind: 'insights', summary: 'Harbor and Old Town: mean price_k 612 vs 420 elsewhere (+46%); mostly apartments.' }];
    const { report_draft } = await post('/api/report/draft', { selected_history, screenshots });
    await post('/api/report/latex', { report_draft, screenshots });
  }),
]);
