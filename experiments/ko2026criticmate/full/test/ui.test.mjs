// Smoke test: render the client with a full session in jsdom and check every step's view is reachable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const session = {
  screenshot: 'data:image/png;base64,iVBORw0KGgo=', task: 'pay', default_guidelines: [{ id: 'H1', title: 'Visibility', description: 'd' }],
  sections: [{ id: 's1', name: 'Header', description: 'd', bbox: { x: 0, y: 0, w: 100, h: 10 } }],
  components: [{ id: 'c1', section_id: 's1', name: 'Pay', type: 'button', bbox: { x: 1, y: 1, w: 10, h: 5 } }],
  component_analyses: [{ component_id: 'c1', component_name: 'Pay', section_id: 's1', visual: 'grey', functional: 'pays' }],
  section_analyses: [{ section_id: 's1', section_name: 'Header', role: 'r', summary: 's' }],
  priorities: 'a11y', guidelines: [{ id: 'H1', title: 'Visibility', description: 'd', source: 'default' }],
  guideline_history: [{ guidelines: [{ id: 'H1', title: 'V0', description: 'd', source: 'default' }], notes: null }, { guidelines: [{ id: 'H1', title: 'Visibility', description: 'd', source: 'default' }], notes: 'x' }],
  guideline_notes: '', section_gaps: [{ id: 'sg1', section_id: 's1', guideline_ids: ['H1'], problem: 'p', severity: 'high' }],
  component_gaps: [{ id: 'cg1', component_id: 'c1', guideline_ids: ['H1'], problem: 'q', severity: 'low' }],
  root_causes: [{ id: 'rc1', cause: 'weak hierarchy', gap_ids: ['sg1', 'cg1'] }],
  critiques: [{ id: 'cr1', title: 'T', problem: 'P', root_cause: 'weak hierarchy', affected: ['Pay'], guidelines: ['Visibility'], severity: 'high', fix: 'F' }],
  stale: {}, warnings: {},
};

test('client renders all stages from a full session', async () => {
  const html = await readFile('public/index.html', 'utf8');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
  const w = dom.window;
  w.localStorage.setItem('system-x-session-v1', JSON.stringify(session));
  w.fetch = async () => ({ ok: true, json: async () => ({ default_guidelines: [] }) });
  const errors = [];
  w.addEventListener('error', (e) => errors.push(e.message));
  w.eval(await readFile('public/app.js', 'utf8'));
  await new Promise((r) => setTimeout(r, 50));
  const doc = w.document;
  assert.deepEqual(errors, []);
  for (const k of ['sections', 'components', 'component_analyses', 'section_analyses', 'guidelines', 'section_gaps', 'component_gaps', 'root_causes', 'critiques'])
    assert.ok(doc.getElementById(`card-${k}`), `card ${k}`);
  assert.equal(doc.querySelectorAll('.box').length, 2);
  assert.match(doc.querySelector('#card-guidelines').textContent, /Earlier rounds \(1\)/);
  assert.match(doc.querySelector('#card-root_causes').textContent, /weak hierarchy/);
  assert.equal(doc.querySelectorAll('.critique').length, 1);
  // human modify: editing a section marks downstream steps stale
  const input = doc.querySelector('#card-sections input[type=text]');
  input.value = 'Top bar'; input.dispatchEvent(new w.Event('input'));
  assert.equal(doc.querySelector('[data-badge="components"]').textContent, 'stale');
});
