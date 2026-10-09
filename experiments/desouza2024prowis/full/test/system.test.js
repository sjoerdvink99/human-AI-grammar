import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { composeSimulationConfig, translateToWorkflow, ValidationError } from '../server/tool1/config.js';
import { computeFieldStatistics } from '../server/tool1/extract.js';
import { pca2d } from '../server/tool1/compare.js';
import { scenarioProbabilities, ensembleStatistics } from '../server/tool1/ensemble.js';
import { createApp } from '../server/index.js';

const RS = { start: '2026-11-20T00:00:00Z', duration: 6, icbc: 'GFS', resolution: 27, microphysics: 'WSM6', cumulus: 'Kain-Fritsch', pbl: 'YSU' };
const D01 = { latMin: 36, latMax: 46, lonMin: 2, lonMax: 16 };
const D02 = { latMin: 40, latMax: 43, lonMin: 7, lonMax: 11 };

test('compose validates settings and nesting', () => {
  const c = composeSimulationConfig(RS, [D01, D02], { id: 'r1' });
  assert.equal(c.domains.length, 2);
  assert.equal(c.domains[1].resolution, 9);
  assert.throws(() => composeSimulationConfig({ ...RS, icbc: 'XYZ' }, [D01], { id: 'r' }), ValidationError);
  assert.throws(() => composeSimulationConfig(RS, [D01, { latMin: 20, latMax: 50, lonMin: 0, lonMax: 5 }], { id: 'r' }), /inside d01/);
  assert.throws(() => composeSimulationConfig({ ...RS, resolution: 9 }, [D01], { id: 'r' }), /limit/);
  assert.throws(() => composeSimulationConfig(RS, [], { id: 'r' }), /at least one/);
});

test('workflow reuses compatible preprocessing of the parent only', () => {
  const parent = composeSimulationConfig(RS, [D01], { id: 'p' });
  const tasks = ['geogrid', 'ungrib', 'metgrid', 'real', 'wrf'].map((id) => ({ id, status: 'completed' }));
  const physicsChild = composeSimulationConfig({ ...RS, microphysics: 'Thompson' }, [D01], { id: 'c1', parentId: 'p' });
  const w1 = translateToWorkflow(physicsChild, [{ config: parent, tasks }]);
  assert.deepEqual(w1.nodes.map((n) => n.reuseFrom), ['p', 'p', 'p', 'p', null]);
  const icbcChild = composeSimulationConfig({ ...RS, icbc: 'ERA5' }, [D01], { id: 'c2', parentId: 'p' });
  const w2 = translateToWorkflow(icbcChild, [{ config: parent, tasks }]);
  assert.deepEqual(w2.nodes.map((n) => n.reuseFrom), ['p', null, null, null, null]);
});

test('field statistics: spatial series, windowed map, point series', () => {
  const fd = { runId: 'r', domainId: 'd01', variable: 'PRECIP', grid: { nx: 2, ny: 1, lat0: 0, lon0: 0, dlat: 1, dlon: 1 }, hours: [0, 1, 2], valid: ['a', 'b', 'c'], values: [[0, 2], [4, 6], [8, 10]] };
  const s = computeFieldStatistics(fd, { spatialAgg: 'mean', temporalAgg: 'sum', t0: 1, t1: 2, point: { i: 1, j: 0 } });
  assert.deepEqual(s.series, [1, 5, 9]);
  assert.deepEqual(s.map, [12, 16]);
  assert.deepEqual(s.pointSeries.values, [2, 6, 10]);
});

test('PCA separates distinct runs', () => {
  const { coords, explained } = pca2d([[1, 2, 3], [1.1, 2.1, 3.2], [5, 9, 1]]);
  assert.equal(coords.length, 3);
  assert.ok(explained[0] > 0.8);
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(d(coords[0], coords[1]) < d(coords[0], coords[2]));
});

test('scenario probability is the fraction of members meeting the threshold', () => {
  const grid = { nx: 2, ny: 1, lat0: 0, lon0: 0, dlat: 1, dlon: 1 };
  const ef = { ensembleId: 'e', variable: 'PRECIP', grid, members: [{ id: 'a' }, { id: 'b' }], valid: ['2026-01-01T00:00:00.000Z', '2026-01-01T01:00:00.000Z'],
    values: [[[1, 0], [1, 0]], [[0, 0], [3, 0]]], available: [2, 2] };
  const one = scenarioProbabilities(ef, { op: '>=', threshold: 1, accumHours: 1 });
  assert.deepEqual(one.mapAt, [0.5, 0]);
  const two = scenarioProbabilities(ef, { op: '>=', threshold: 2, accumHours: 2 }, { timeIndex: 1 });
  assert.deepEqual(two.mapAt, [1, 0]); // a: 1+1=2, b: 0+3=3
  const st = ensembleStatistics(ef, { statistic: 'max' });
  assert.deepEqual(st.map, [2, 0]); // mean over time of member max: (1 + 3) / 2
});

test('end to end: launch, derive, abort/restart, compare, ensemble, scenario', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-'));
  const { server, wm, store } = createApp({ dataDir: dir, msPerHour: 5, msPerPrepStep: 8, failProb: 0 });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const api = async (p, body) => { const r = await fetch(base + p, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const wait = async (id, statuses) => { for (let k = 0; k < 400; k++) { const r = await api(`/api/runs/${id}`); if (statuses.includes(r.json.status)) return r.json; await new Promise((x) => setTimeout(x, 20)); } throw new Error('timeout'); };
  try {
    const a = (await api('/api/runs', { run_settings: RS, domain_regions: [D01, D02] })).json;
    await wait(a.config.id, ['completed']);
    const b = (await api('/api/runs', { parentId: a.config.id, run_settings: { ...RS, cumulus: 'None' }, domain_regions: [D01, D02] })).json;
    assert.equal(b.workflow.nodes.find((n) => n.id === 'real').reuseFrom, a.config.id);
    await wait(b.config.id, ['completed']);
    const graph = (await api('/api/runs')).json;
    assert.deepEqual(graph.edges, [{ from: a.config.id, to: b.config.id }]);
    const bad = await api('/api/runs', { run_settings: { ...RS, duration: 999 }, domain_regions: [D01] });
    assert.equal(bad.status, 400);
    // abort + restart
    wm.msPerHour = 40;
    const c = (await api('/api/runs', { run_settings: { ...RS, duration: 20, icbc: 'ERA5' }, domain_regions: [D01] })).json;
    await wait(c.config.id, ['running']);
    assert.equal((await api(`/api/runs/${c.config.id}/action`, { action: 'abort' })).status, 200);
    await wait(c.config.id, ['aborted']);
    wm.msPerHour = 5;
    await api(`/api/runs/${c.config.id}/action`, { action: 'restart' });
    const done = await wait(c.config.id, ['completed']);
    assert.ok(done.tasks.find((t) => t.id === 'wrf').message.startsWith('restarted') || done.progress.hour === 20);
    // runtime stats
    const st = (await api(`/api/runs/${a.config.id}/stats?domain=d02&var=T2&spatialAgg=max&temporalAgg=mean&t0=1&t1=3&pi=2&pj=2`)).json;
    assert.equal(st.series.length, 7); assert.deepEqual(st.window, [1, 3]); assert.equal(st.pointSeries.values.length, 7);
    // compare
    const cmp = (await api('/api/compare')).json;
    assert.equal(cmp.runs.length, 3); assert.equal(cmp.runs[0].features.length, 9);
    // ensemble
    const ens = (await api('/api/ensembles', { name: 'E', members: [a.config.id, b.config.id, c.config.id] })).json;
    const es = (await api(`/api/ensembles/${ens.id}/stats?var=PRECIP&statistic=std`)).json;
    assert.equal(es.memberMatrix.length, 3);
    const sc = (await api(`/api/ensembles/${ens.id}/scenario`, { var: 'PRECIP', op: '>=', threshold: 1, accumHours: 3 })).json;
    assert.ok(sc.mapAt.every((p) => p >= 0 && p <= 1));
    assert.equal((await api('/api/ensembles', { members: [a.config.id] })).status, 400);
  } finally {
    server.close();
    store.saveNow();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
