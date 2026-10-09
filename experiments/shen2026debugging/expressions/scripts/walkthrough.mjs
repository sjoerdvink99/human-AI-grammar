// End-to-end walk through processes 1-5 against a running server (default http://localhost:3001).
const BASE = process.env.BASE || 'http://localhost:3001';
const post = async (p, b) => {
  const t = Date.now();
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const j = await r.json();
  console.log(`\n== ${p} (${r.status}, ${((Date.now() - t) / 1000).toFixed(1)}s)`);
  if (!r.ok) throw new Error(j.error);
  return j;
};
const spec = JSON.stringify({ data: { values: [{ region: 'North', sales: '120' }, { region: 'South', sales: '340' }, { region: 'East', sales: '90' }] }, mark: 'bar', encoding: { x: { field: 'region', type: 'nominal' }, y: { field: 'sales', type: 'nominal' } } });
const question = 'Bars should show sales per region sorted high to low, but the y axis is weird and order is alphabetical.';

const { intent } = await post('/api/intent', { question, defectiveSpec: spec, images: [] });
console.log(intent);
const run = async (ctx) => {
  const { plans } = await post('/api/plans', ctx); console.log(plans);
  const { documents } = await post('/api/match', { plans }); console.log(documents.map((d) => d.id));
  const { summaries } = await post('/api/summaries', { ...ctx, plans, documents }); console.log(summaries.map((s) => s.docId + ': ' + s.summary.slice(0, 80)));
  const { candidates } = await post('/api/specs', { ...ctx, documents, summaries });
  const views = [];
  for (const c of candidates) { const v = await post('/api/execute', { spec: c.spec }); console.log(c.rationale, '->', v.ok, v.errors, v.warnings); views.push(v); }
  return { candidates, views };
};
const r0 = await run({ intent });
const sel = r0.candidates[r0.views.findIndex((v) => v.svg)];
const { feedbackIntent } = await post('/api/feedback-intent', { intent, spec: sel.spec, annotatedView: null, annotations: [{ kind: 'rect', points: [{ x: 0, y: 150 }, { x: 120, y: 200 }], label: 'labels' }], feedbackText: 'Make the bars orange and add value labels on top.', viewSize: { width: 200, height: 250 } });
console.log(feedbackIntent);
const { history } = await post('/api/history', { history: null, question, intent, spec: sel.spec, feedbackIntent });
const r1 = await run({ history });
console.log(r1.candidates[0].spec);
const edited = r1.candidates[0].spec.replace('"bar"', '"barr"');
console.log(await post('/api/execute', { spec: edited }).then((v) => ({ ok: v.ok, errors: v.errors })));
