// End-to-end walk through every process against a running server (uses the real model).
import fs from 'node:fs';
import { parseCsv, schemaLine } from '../src/lib/api.ts';
import { evaluateSpec } from '../src/lib/tools.ts';
import { composeSubgraph, insertStep, proposalGraph } from '../src/lib/graph.ts';
import { applyParams, extractParams } from '../src/lib/params.ts';
import { composeVersionTree, extractHistory, restoreVersion } from '../src/lib/versions.ts';

const base = process.env.BASE ?? 'http://localhost:3001';
async function api<T>(name: string, body: unknown): Promise<T> {
  const t = Date.now();
  const r = await fetch(`${base}/api/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${name}: ${j.error}`);
  console.log(`✓ ${name} (${Date.now() - t}ms)`);
  return j.result;
}
const ds = parseCsv('sample_sales.csv', fs.readFileSync('data/sample_sales.csv', 'utf8'));
const show = (k: string, v: unknown) => console.log(`  ${k}:`, typeof v === 'string' ? v.slice(0, 300) : JSON.stringify(v).slice(0, 300));

// P1
const r1 = `Which product grew fastest in online revenue over the year, per region?\n\n${schemaLine(ds)}`;
const r2 = await api<string>('expand', { r1 }); show('r2', r2);
const r3 = await api<any>('translate-spec', { r2 }); show('r3', r3);
const r4 = evaluateSpec(r3); show('r4', r4);
const d = await api<any>('decompose', { r2, r3, r4 }); show('r5/r6', d.steps.map((s: any) => s.id));
const r5 = proposalGraph(d, r3.dataset_columns.length ? r3.dataset_columns : ds.columns);
const r8 = composeSubgraph(r5, r5.nodes.map((n) => n.id));
const r6: Record<string, string> = Object.fromEntries(d.steps.map((s: any) => [s.id, s.instruction]));
// P3
const step = r8.nodes[r8.nodes.length - 1];
const r15 = r6[step.id];
const r16 = await api<string>('generate-code', { graph: r8, title: step.title, r15 }); show('r16', r16);
// P10
const r23 = await api<any>('execute', { sql: r16, dataset: ds }); show('r23', r23.rows.slice(0, 3));
// P7
const r16_2 = await api<string>('update-code', { r15: r15 + ' Only include the top 3 results.', r16, columns: r8.columns }); show('r16_2', r16_2);
// P8
const r15_3 = await api<string>('describe-code', { r15, r16: r16_2 }); show('r15_3', r15_3);
// P9
const r21 = extractParams(r16_2); show('r21', r21.map((p) => `${p.name}=${p.value}`));
if (r21.length) { const r16_4 = applyParams(r16_2, r21); await api('execute', { sql: r16_4, dataset: ds }); }
// P11
const r27 = await api<string>('ask', { graph: r8, title: step.title, r16: r16_2, r26: 'Does this handle months with no sales?' }); show('r27', r27);
// P4
const r18 = await api<any[]>('candidate-steps', { graph: r8, r6, r17: 'exclude heavily discounted orders' }); show('r18', r18.map((c) => c.title));
const { graph: r8_2 } = insertStep(r8, r18[0]);
// P12
const r29 = composeVersionTree(extractHistory(r8_2), r8_2.version); show('r29', r29.links);
const r8_3 = restoreVersion(r8_2, { versionId: r8.version }); show('r8_3 nodes', r8_3.nodes.length);
// P5
const r20 = await api<string[]>('suggest-steps', { graph: r8, r2: r2 + ' Also compare with retail.', r6 }); show('r20', r20);
// P6
const r2_3 = await api<string>('recompose-goal', { r2, steps: r8.nodes.map((n) => ({ title: n.title, instruction: r6[n.id] })) }); show('r2_3', r2_3);
// P2
const nodes = [{ id: 'online', sql: "SELECT * FROM data WHERE channel='Online'" }, { id: 'by_product', sql: 'SELECT product, SUM(revenue) AS rev FROM online GROUP BY product ORDER BY rev DESC' }];
const edges = [{ from: 'online', to: 'by_product' }];
const ex = await api<any>('execute-pipeline', { nodes, edges, dataset: ds }); show('r12', ex.output.rows);
const r13 = await api<Record<string, string>>('describe-pipeline', { nodes, edges, output: ex.output }); show('r13', r13);
const r14 = await api<string>('summarize-pipeline', { nodes, edges, descriptions: r13 }); show('r14', r14);
console.log('ALL PROCESSES OK');
