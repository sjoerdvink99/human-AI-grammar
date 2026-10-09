// End-to-end walk through process 1 against a running server (real model calls).
import { readFile, writeFile } from 'node:fs/promises';
const base = process.env.BASE || 'http://localhost:5173';
const post = async (p, b) => { const t = Date.now(); const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); const d = await r.json(); if (!r.ok) throw new Error(p + ': ' + d.error); console.log(p, `${((Date.now() - t) / 1000).toFixed(0)}s`, d.warnings?.length ? d.warnings : ''); return d; };
const screenshot = 'data:image/png;base64,' + (await readFile(process.argv[2] || 'public/samples/checkout.png')).toString('base64');
const task = 'Review the order and pay for it';
const S = { screenshot, task };
S.default_guidelines = (await (await fetch(base + '/api/default-guidelines')).json()).default_guidelines;
S.sections = (await post('/api/sections', S)).sections;                       // human modify: simulate keeping as-is
S.components = (await post('/api/components', S)).components;
S.component_analyses = (await post('/api/component-analyses', S)).component_analyses;
S.section_analyses = (await post('/api/section-analyses', S)).section_analyses;
S.priorities = 'Accessibility for older users; make the payment step feel trustworthy.';
S.guidelines = (await post('/api/guidelines', S)).guidelines;
S.guideline_notes = 'Remove H10 (help and documentation). Add a guideline about showing the total price clearly before paying.';
S.guidelines = (await post('/api/guidelines/revise', S)).guidelines;           // loop round 2
S.section_gaps = (await post('/api/section-gaps', S)).section_gaps;
S.component_gaps = (await post('/api/component-gaps', S)).component_gaps;
S.root_causes = (await post('/api/root-causes', S)).root_causes;
S.critiques = (await post('/api/critiques', S)).critiques;
delete S.screenshot;
await writeFile('.tmp/e2e-result.json', JSON.stringify(S, null, 2));
console.log('sections', S.sections.length, 'components', S.components.length, 'guidelines', S.guidelines.map((g) => g.id).join(','), 'gaps', S.section_gaps.length, S.component_gaps.length, 'roots', S.root_causes.length, 'critiques', S.critiques.length);
