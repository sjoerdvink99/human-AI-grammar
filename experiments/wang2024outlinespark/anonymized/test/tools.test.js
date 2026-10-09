import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeOverviewMap, applySchemaEdit, chartEditToSchemaEdit, buildCodingTasks, composeCharts, validateEvidence, composeReport,
} from '../server/tools.js';
import { parseJson } from '../server/model.js';

const docs = [
  { id: 'd1', title: 'Cool roofs', text: 'White roofs lower roof temperature by 28 degrees.', images: [] },
  { id: 'd2', title: 'Green roofs', text: 'Vegetated roofs retain rainfall and cool top floors.', images: [] },
  { id: 'd3', title: 'Cooling centres', text: 'Public cooling centres reduce heat deaths during heat waves.', images: [] },
];
const extracts = {
  d1: { summary: 'Cool roofs reduce roof temperature.', concepts: ['cool roofs', 'albedo', 'roof temperature'] },
  d2: { summary: 'Green roofs retain stormwater.', concepts: ['green roofs', 'stormwater', 'roof temperature'] },
  d3: { summary: 'Cooling centres reduce mortality.', concepts: ['cooling centres', 'heat mortality', 'outreach'] },
};
const root = [{ id: 'root', label: 'Schema', kind: 'root', parentId: null, description: '' }];

function schemaWithDim() {
  let { nodes, node: dim } = applySchemaEdit(root, { op: 'add', parentId: 'root', label: 'Scale' });
  let r = applySchemaEdit(nodes, { op: 'add', parentId: dim.id, label: 'Building' }); nodes = r.nodes; const b = r.node;
  r = applySchemaEdit(nodes, { op: 'add', parentId: dim.id, label: 'City' }); nodes = r.nodes; const c = r.node;
  return { nodes, dim, b, c };
}

test('P1 compose: overview map places every extracted document in [0,1]', () => {
  const m = composeOverviewMap(docs, extracts);
  assert.equal(m.points.length, 3);
  for (const p of m.points) { assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1); }
  assert.ok(m.clusters.length >= 1);
  assert.deepEqual(composeOverviewMap(docs, extracts), m, 'deterministic');
});

test('P2/P6 schema edits: add, duplicate rejected, merge reassigns, delete unassigns', () => {
  const { nodes, dim, b, c } = schemaWithDim();
  assert.throws(() => applySchemaEdit(nodes, { op: 'add', parentId: dim.id, label: 'city' }));
  assert.throws(() => applySchemaEdit(nodes, { op: 'add', parentId: b.id, label: 'x' }));
  const assignments = [{ taskId: 't1', docId: 'd1', dimensionId: dim.id, categoryId: b.id }];
  const merged = applySchemaEdit(nodes, { op: 'merge', id: b.id, intoId: c.id }, assignments);
  assert.equal(merged.assignments[0].categoryId, c.id);
  const deleted = applySchemaEdit(nodes, { op: 'delete', id: b.id }, assignments);
  assert.equal(deleted.assignments[0].categoryId, null);
});

test('P4 translate: one task per document × dimension; charts compose with unassigned bar', () => {
  const { nodes, dim, b } = schemaWithDim();
  const tasks = buildCodingTasks({ dimensionIds: [dim.id], docIds: [] }, docs, nodes);
  assert.equal(tasks.length, 3);
  assert.equal(tasks[0].categories.length, 2);
  const assignments = [
    { taskId: tasks[0].taskId, docId: 'd1', dimensionId: dim.id, categoryId: b.id },
    { taskId: tasks[1].taskId, docId: 'd2', dimensionId: dim.id, categoryId: null },
  ];
  const [chart] = composeCharts(nodes, assignments);
  assert.deepEqual(chart.bars.map((x) => x.docIds.length), [1, 0, 1]);
  assert.equal(chart.bars.at(-1).label, 'Unassigned');
});

test('P7 chart edits translate to schema edits and reorder works', () => {
  const { nodes, dim, b, c } = schemaWithDim();
  const e = chartEditToSchemaEdit({ op: 'reorderBars', dimensionId: dim.id, order: [c.id, b.id] });
  const r = applySchemaEdit(nodes, e);
  assert.deepEqual(r.nodes.filter((n) => n.parentId === dim.id).map((n) => n.id), [c.id, b.id]);
  const rn = applySchemaEdit(nodes, chartEditToSchemaEdit({ op: 'renameBar', categoryId: b.id, label: 'Household' }));
  assert.equal(rn.nodes.find((n) => n.id === b.id).label, 'Household');
});

test('evidence must be a verbatim span of the document', () => {
  assert.equal(validateEvidence(docs[0].text, 'lower  roof temperature').evidenceVerified, true);
  assert.equal(validateEvidence(docs[0].text, 'made up quote').evidenceVerified, false);
});

test('P8 compose: report text and figure', () => {
  const m = composeOverviewMap(docs, extracts);
  const { text, figureSvg } = composeReport({ selection: [{ docId: 'd1' }], docTexts: { d1: 'Para.' }, documents: docs, extracts, schemaNodes: root, assignments: [], overviewMap: m });
  assert.match(text, /## Cool roofs/);
  assert.match(figureSvg, /^<svg/);
});

test('parseJson tolerates fences and prose', () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('Here: {"a":[1]} done'), { a: [1] });
});
