import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../server/schemas.mjs';
import * as P from '../server/prompts.mjs';

test('sections: ids made unique, bbox normalised from fractions', () => {
  const { items } = V.validateSections({ sections: [
    { id: 's1', name: 'Header', description: 'bar', bbox: { x: 0, y: 0, w: 1, h: 0.1 } },
    { id: 's1', name: 'Body', description: '', bbox: { x: 0, y: 10, w: 100, h: 200 } },
    { id: 's3', name: '', description: '' },
  ] });
  assert.equal(items.length, 2);
  assert.notEqual(items[0].id, items[1].id);
  assert.deepEqual(items[0].bbox, { x: 0, y: 0, w: 100, h: 10 });
  assert.equal(items[1].bbox.h, 90);
});

test('components must reference an existing section', () => {
  const { items, warnings } = V.validateComponents({ components: [
    { id: 'c1', section_id: 's1', name: 'Pay', type: 'button', bbox: { x: 1, y: 1, w: 1, h: 1 } },
    { id: 'c2', section_id: 'zz', name: 'Ghost', type: 'button', bbox: { x: 1, y: 1, w: 1, h: 1 } },
  ] }, [{ id: 's1' }]);
  assert.equal(items.length, 1);
  assert.match(warnings[0], /unknown section/);
});

test('component analyses carry the component name and section forward', () => {
  const { items, warnings } = V.validateComponentAnalyses({ component_analyses: [{ component_id: 'c1', visual: 'grey', functional: 'pays' }] },
    [{ id: 'c1', name: 'Pay', section_id: 's2' }, { id: 'c2', name: 'Cancel', section_id: 's2' }]);
  assert.deepEqual(items[0], { component_id: 'c1', component_name: 'Pay', section_id: 's2', visual: 'grey', functional: 'pays' });
  assert.match(warnings[0], /Cancel/);
});

test('gaps must cite known targets and guidelines; empty list is allowed', () => {
  const r = V.validateSectionGaps({ section_gaps: [
    { section_id: 's1', guideline_ids: ['H1', 'X9'], problem: 'p', severity: 'high' },
    { section_id: 's1', guideline_ids: ['X9'], problem: 'q', severity: 'low' },
    { section_id: 's9', guideline_ids: ['H1'], problem: 'r', severity: 'low' },
  ] }, ['s1'], ['H1']);
  assert.equal(r.items.length, 1);
  assert.deepEqual(r.items[0].guideline_ids, ['H1']);
  assert.equal(r.items[0].id, 'sg1');
  assert.equal(V.validateComponentGaps({ component_gaps: [] }, ['c1'], ['H1']).items.length, 0);
});

test('root causes only reference existing gaps and report ungrouped ones', () => {
  const { items, warnings } = V.validateRootCauses({ root_causes: [{ cause: 'weak hierarchy', gap_ids: ['sg1', 'nope'] }] }, ['sg1', 'cg1']);
  assert.deepEqual(items[0].gap_ids, ['sg1']);
  assert.match(warnings.at(-1), /cg1/);
});

test('critiques resolve root cause and guideline titles so they stand alone', () => {
  const { items } = V.validateCritiques({ critiques: [{ root_cause_id: 'rc1', title: 'T', problem: 'P', affected: ['Pay'], guideline_ids: ['H8', 'X'], severity: 'high', fix: 'F' }] },
    [{ id: 'rc1', cause: 'weak hierarchy' }], [{ id: 'H8', title: 'Aesthetic' }]);
  assert.equal(items[0].root_cause, 'weak hierarchy');
  assert.deepEqual(items[0].guidelines, ['Aesthetic']);
});

test('prompts include only their preceding state', () => {
  const p = P.extractComponentsPrompt({ task: 'pay', sections: [{ id: 's1', name: 'Header', description: 'd', bbox: {} }] });
  assert.match(p, /s1/);
  assert.match(p, /pay/);
  const g = P.composeGuidelinesPrompt({ task: 't', component_analyses: [], section_analyses: [], default_guidelines: [{ id: 'H1' }], priorities: 'accessibility' });
  assert.match(g, /accessibility/);
  assert.match(g, /H1/);
});
