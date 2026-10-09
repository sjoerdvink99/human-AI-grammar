// Offline tests: HAI_FAKE_MODEL makes callModel return each schema's example, so flows run without the CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const dir = mkdtempSync(`${tmpdir()}/hai-test-`);
process.env.HAI_DATA = dir;
process.env.HAI_FAKE_MODEL = '1';
mkdirSync(`${dir}/scene`, { recursive: true });
writeFileSync(`${dir}/scene/scene_graph.json`, JSON.stringify({
  version: 1, location: 'test', bounds: { min: [-12, 0, -12], max: [12, 8, 12] }, edges: [],
  nodes: [{ id: 'fountain_1', label: 'fountain', kind: 'real', bbox: { min: [-1.6, 0, -1.6], max: [1.6, 1.4, 1.6] } }],
}));

const { sanitizeParts, placedBBox } = await import('../shared/mesh.js');
const store = await import('../server/store.js');
const { validateSvg, rasterize, extractForeground } = await import('../server/vision.js');
const jobs = await import('../server/jobs.js');
const { PRESETS } = await import('../server/library.js');

test('sanitizeParts drops invalid parts and grounds the mesh', () => {
  const parts = sanitizeParts([{ shape: 'box', size: [1, 2, 1], position: [5, 3, 5], color: '#ff0000' }, { shape: 'blob', size: [1, 1, 1], position: [0, 0, 0], color: 'red' }]);
  assert.equal(parts.length, 1);
  assert.deepEqual(parts[0].position, [0, 1, 0]);
});

test('placedBBox accounts for scale and rotation', () => {
  const b = placedBBox([2, 1, 1], [0, 0, 0], Math.PI / 2, 2);
  assert.ok(Math.abs(b.max[2] - 2) < 0.01 && Math.abs(b.max[1] - 2) < 0.01);
});

test('tool_9 execute: add, update, remove; real objects cannot be removed', () => {
  store.resetSession();
  const g2 = store.executeScene({ op: 'add', assetId: PRESETS[0].id, placement: { position: [4, 0, 4], rotationY: 0, scale: 1, rationale: '' } });
  assert.equal(g2.version, 2);
  const v = g2.nodes.find((n) => n.kind === 'virtual')!;
  const g3 = store.executeScene({ op: 'update', id: v.id, position: [5, 0, 5], rotationY: 1, scale: 2 });
  assert.equal(g3.nodes.find((n) => n.id === v.id)!.scale, 2);
  assert.throws(() => store.executeScene({ op: 'remove', ids: ['fountain_1'] }));
  const g4 = store.executeScene({ op: 'remove', ids: [v.id] });
  assert.equal(g4.nodes.filter((n) => n.kind === 'virtual').length, 0);
  assert.equal(store.getSession().sceneGraphs.length, 4); // earlier versions kept
});

test('model_9 output validation and model_10 foreground extraction', () => {
  assert.throws(() => validateSvg('<svg><script>alert(1)</script></svg>'));
  const svg = validateSvg('<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#eeeeee"/><circle cx="50" cy="50" r="25" fill="#d2691e"/></svg>');
  const fg = extractForeground(rasterize(svg, 100));
  assert.ok(fg.width < 70 && fg.width > 45);
  assert.equal(fg.data[3], 0); // corner is transparent
});

async function waitJob(id: string, until: (s: string) => boolean) {
  for (let i = 0; i < 200; i++) { const j = jobs.getJob(id)!; if (until(j.status)) return j; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error('timeout');
}

test('process 8: AI-decided generation and placement runs end to end', async () => {
  store.resetSession();
  const job = jobs.startCommand('put a red bench next to the fountain', 'decided');
  const j = await waitJob(job.id, (s) => s === 'done' || s === 'error');
  assert.equal(j.status, 'done', j.error);
  assert.deepEqual(j.steps.map((s) => s.key), ['model_5 translate', 'model_7 assign', 'tool_9 extract', 'model_8 expand', 'model_9 generate', 'model_10 extract', 'model_11 translate', 'model_12 generate', 'tool_9 execute']);
  const virt = store.currentGraph().nodes.filter((n) => n.kind === 'virtual');
  assert.equal(virt.length, 1);
  // placement was nudged off the fountain (example placement is clear; check no overlap anyway)
  const f = store.currentGraph().nodes.find((n) => n.id === 'fountain_1')!;
  assert.ok(virt[0].bbox.min[0] > f.bbox.max[0] || virt[0].bbox.max[0] < f.bbox.min[0] || virt[0].bbox.min[2] > f.bbox.max[2] || virt[0].bbox.max[2] < f.bbox.min[2]);
});

test('process 9: AI-assisted generation waits for mesh and placement choices', async () => {
  store.resetSession();
  const job = jobs.startCommand('add a red bench', 'assisted');
  let j = await waitJob(job.id, (s) => s === 'awaiting' || s === 'error');
  assert.equal(j.awaiting?.kind, 'mesh');
  assert.equal(j.awaiting?.options.length, 3);
  jobs.choose(job.id, { index: 1 });
  await new Promise((r) => setTimeout(r, 20));
  j = await waitJob(job.id, (s) => s === 'awaiting' || s === 'error');
  assert.equal(j.awaiting?.kind, 'placement');
  jobs.choose(job.id, { regenerate: true });
  await new Promise((r) => setTimeout(r, 20));
  j = await waitJob(job.id, (s) => s === 'awaiting');
  jobs.choose(job.id, { index: 0 });
  j = await waitJob(job.id, (s) => s === 'done' || s === 'error');
  assert.equal(j.status, 'done', j.error);
  assert.equal(store.currentGraph().nodes.filter((n) => n.kind === 'virtual').length, 1);
});
