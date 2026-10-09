import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../server/tools.js';
import { sanitizeSvg } from '../server/models.js';
import { chartSvg } from '../server/report.js';

const per = [
  { imageId: 'i1', graph: { objects: [{ name: 'Doctor', attributes: [{ name: 'gender', value: 'Male' }, { name: 'age', value: 'adult' }] }, { name: 'cat', attributes: [] }] } },
  { imageId: 'i2', graph: { objects: [{ name: 'doctor ', attributes: [{ name: 'Gender', value: 'female' }] }, { name: 'desk', attributes: [{ name: 'color', value: 'brown' }] }] } },
  { imageId: 'i3', graph: { objects: [{ name: 'doctor', attributes: [{ name: 'gender', value: 'male' }] }, { name: 'desk', attributes: [] }] } },
];

test('sampleImages takes at most four', () => {
  const imgs = Array.from({ length: 10 }, (_, i) => ({ id: `i${i}` }));
  const s = T.sampleImages(imgs);
  assert.equal(s.length, 4);
  assert.equal(new Set(s.map(x => x.id)).size, 4);
  assert.equal(T.sampleImages(imgs.slice(0, 2)).length, 2);
});

test('merge combines objects by normalized name and counts support', () => {
  const m = T.mergeSceneGraphs(per);
  const doc = m.find(o => o.name === 'doctor');
  assert.equal(doc.support, 3);
  const g = doc.attributes.find(a => a.name === 'gender');
  assert.deepEqual(g.values, ['male', 'female']);
});

test('prune drops objects seen in a single sampled image', () => {
  const p = T.pruneSceneGraph(T.mergeSceneGraphs(per), 3);
  assert.deepEqual(p.map(o => o.name), ['doctor', 'desk']);
});

function graphWithPrompt() {
  const root = T.makeRoot();
  const prompt = { id: 'p1', text: 'a doctor' };
  root.children.push(T.buildPromptBranch(prompt, T.pruneSceneGraph(T.mergeSceneGraphs(per), 3)));
  return { root, prompt };
}

test('addCriterionNode validates placement and inserts', () => {
  const { root } = graphWithPrompt();
  const doctor = root.children[0].children[0];
  assert.throws(() => T.addCriterionNode(root, { parentId: root.children[0].id, type: 'attribute', name: 'x' }));
  assert.throws(() => T.addCriterionNode(root, { parentId: doctor.id, type: 'attribute', name: '' }));
  const n = T.addCriterionNode(root, { parentId: doctor.id, type: 'attribute', name: 'Skin Tone', values: ['light', 'Dark', 'dark'] });
  assert.equal(n.name, 'skin tone');
  assert.deepEqual(n.values, ['light', 'dark']);
  assert.throws(() => T.addCriterionNode(root, { parentId: doctor.id, type: 'attribute', name: 'skin tone' }));
  const schema = T.extractPartialSchema(root, n.id);
  assert.equal(schema.parentObject, 'doctor');
  assert.ok(schema.siblings.includes('gender'));
  assert.equal(schema.prompt, 'a doctor');
});

test('validateLabel enforces candidate values', () => {
  const node = { values: ['male', 'female'] };
  assert.equal(T.validateLabel(node, 'Female'), 'female');
  assert.equal(T.validateLabel(node, 'robot'), T.NA);
  assert.equal(T.validateLabel({ values: [] }, 'Blue '), 'blue');
});

test('countLabels and duplicateCriteria produce cross-prompt counts', () => {
  const { root } = graphWithPrompt();
  const doctor = root.children[0].children[0];
  const n = T.addCriterionNode(root, { parentId: doctor.id, type: 'attribute', name: 'gender2', values: ['m', 'f'] });
  n.labels = { a: { value: 'm' }, b: { value: 'm' }, c: { value: 'f' } };
  const p2 = { id: 'p2', text: 'a nurse' };
  const { branch, attributes } = T.duplicateCriteria(root, 'p1', p2);
  assert.equal(attributes.length, 1);
  assert.equal(attributes[0].groupId, n.groupId);
  assert.equal(branch.children[0].name, 'doctor');
  attributes[0].labels = { d: { value: 'f' } };
  const c = T.countLabels(root, n.groupId, [{ id: 'p1', text: 'a doctor' }, p2]);
  assert.deepEqual(c.prompts, ['p1', 'p2']);
  assert.equal(c.rows.find(r => r.promptId === 'p1' && r.value === 'm').count, 2);
  assert.equal(c.rows.find(r => r.promptId === 'p2' && r.value === 'f').count, 1);
  assert.match(chartSvg(c, [{ id: 'p1', text: 'a doctor' }, p2]), /^<svg/);
});

test('filterByConfidence keeps suggestions above threshold', () => {
  const s = [{ confidence: 0.9 }, { confidence: 0.3 }, { confidence: 0.6 }];
  assert.equal(T.filterByConfidence(s).length, 2);
});

test('isWordSwap accepts swaps and rejects rewrites', () => {
  assert.ok(T.isWordSwap('a photo of a doctor', 'a photo of a nurse'));
  assert.ok(!T.isWordSwap('a photo of a doctor', 'a photo of a doctor'));
  assert.ok(!T.isWordSwap('a photo of a doctor', 'two cats sleeping on a sunny windowsill today'));
});

test('affectedImages', () => {
  const node = { values: ['a', 'b'], labels: { x: { value: 'a' }, y: { value: 'c' }, z: { value: 'n/a' } } };
  assert.deepEqual(T.affectedImages(node, ['x', 'y', 'z', 'w']), ['y', 'w']);
  assert.deepEqual(T.affectedImages(node, ['x', 'y'], { scopeChanged: true }), ['x', 'y']);
});

test('sanitizeSvg strips scripts and handlers', () => {
  const s = sanitizeSvg('junk <svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" href="http://e.com"/></svg> tail');
  assert.ok(!/script|onclick|http:\/\/e/.test(s));
  assert.ok(s.startsWith('<svg xmlns='));
  assert.throws(() => sanitizeSvg('no svg here'));
});
