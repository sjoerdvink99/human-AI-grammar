// Walks the whole process once through the HTTP API with the mock provider.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { server, STEP_INPUTS, buildInput } from '../server.mjs';
import { normBox } from '../lib/steps.mjs';
import { extractJson } from '../lib/model.mjs';

let base;
before(async () => { await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`; });
after(() => server.close());

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const post = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};

test('full process with mock model', async () => {
  const up = await post('/api/upload', { dataUrl: PNG });
  assert.equal(up.status, 200);
  const S = { screenshot: up.body, task: 'Book a table' };
  const run = async (step, extra = {}) => {
    const r = await post(`/api/steps/${step}`, { ...S, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.output;
  };
  S.sections = await run('extractSections');
  assert.ok(S.sections.length > 0);
  S.components = await run('extractComponents');
  assert.ok(S.components.every((c) => S.sections.some((s) => s.id === c.section_id)));
  S.component_analyses = await run('generateComponentAnalyses');
  assert.equal(S.component_analyses.length, S.components.length);
  S.section_analyses = await run('composeSectionAnalyses');
  assert.equal(S.section_analyses.length, S.sections.length);
  S.guidelines = await run('composeGuidelines', { priorities: 'accessibility' });
  const revised = await run('modifyGuidelines', { guideline_notes: 'add error guideline' });
  assert.equal(revised.length, S.guidelines.length + 1);
  S.guidelines = revised;
  S.section_gaps = await run('evaluateSectionGaps');
  S.component_gaps = await run('evaluateComponentGaps');
  assert.ok(S.component_gaps.every((g) => g.related_section_gap_ids.every((id) => S.section_gaps.some((s) => s.id === id))));
  S.root_causes = await run('composeRootCauses');
  const critiques = await run('generateCritiques');
  assert.ok(critiques.length > 0 && critiques[0].suggestion);
});

test('steps only receive representations of their preceding state', () => {
  assert.deepEqual(STEP_INPUTS.composeSectionAnalyses.includes('guidelines'), false);
  assert.deepEqual(STEP_INPUTS.evaluateSectionGaps.includes('sections'), false);
  assert.throws(() => buildInput('extractSections', { screenshot: { id: '../x' }, task: 't' }), /Invalid screenshot/);
});

test('modifyGuidelines requires notes; task required', async () => {
  const up = await post('/api/upload', { dataUrl: PNG });
  assert.equal((await post('/api/steps/modifyGuidelines', { screenshot: up.body, task: 't', guidelines: [], guideline_notes: '' })).status, 500);
  assert.equal((await post('/api/steps/extractSections', { screenshot: up.body, task: '' })).status, 500);
});

test('validation helpers', () => {
  assert.deepEqual(normBox({ x: -5, y: 50, w: 200, h: 'x' }), { x: 0, y: 50, w: 100, h: 1 });
  assert.deepEqual(extractJson('here ```json\n{"items":[]}\n```'), { items: [] });
});
