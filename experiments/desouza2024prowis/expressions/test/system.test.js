import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { composeConfig } from '../server/compose.js';
import { pca2, scenarioProbabilities, ensembleStatistics } from '../server/analysis.js';

const settings = { start: '2026-12-03T00:00:00Z', duration_h: 6, dx_km: 45, microphysics: 'Thompson', cumulus: 'Kain-Fritsch', pbl: 'YSU', members: 3, perturbation: 0.5, seed: 7 };
const d01 = { lon0: 0, lon1: 10, lat0: 42, lat1: 50 };

test('compose validates domains', () => {
  assert.throws(() => composeConfig(settings, []), /at least one domain/);
  assert.throws(() => composeConfig(settings, [d01, { lon0: 12, lon1: 14, lat0: 43, lat1: 45 }]), /inside d01/);
  const c = composeConfig(settings, [d01, { lon0: 2, lon1: 5, lat0: 44, lat1: 47 }]);
  assert.equal(c.domains[1].parent, 'd01');
  assert.equal(c.domains[1].dx_km, 15);
});

test('analysis helpers', () => {
  const { coords } = pca2([{ run: 'a', vector: [0, 0] }, { run: 'b', vector: [2, 0] }, { run: 'c', vector: [1, 1] }]);
  assert.equal(coords.length, 3);
  const fields = { variable: 'RAIN', times: [0], members: [{ frames: [[1, 5]] }, { frames: [[3, 0]] }] };
  assert.deepEqual(scenarioProbabilities(fields, { op: '>', threshold: 2 }).maps[0], [0.5, 0.5]);
  assert.deepEqual(ensembleStatistics(fields, { statistic: 'mean' }).maps[0], [2, 2.5]);
});

test('end-to-end: launch, control, branch, ensemble, scenario', async () => {
  const app = createApp({ speed: 20 });
  const R = app.routes;
  try {
    const out = R['POST /api/experiments']({}, { run_settings: settings, domain_regions: [d01] });
    assert.equal(out.runs.length, 3);
    assert.throws(() => R['POST /api/runs/:id/action']({}, { action: 'resume' }, { id: 'r1' }), /cannot resume/);
    const wait = async (pred) => { for (let i = 0; i < 200 && !pred(); i++) await new Promise((r) => setTimeout(r, 50)); };
    await wait(() => R['GET /api/state']().runs.every((r) => r.status === 'completed'));
    let st = R['GET /api/state']();
    assert.ok(st.runs.every((r) => r.status === 'completed'), JSON.stringify(st.runs.map((r) => r.status)));
    assert.ok(st.graph.nodes.find((n) => n.id === 'r1').summary);

    const charts = R['GET /api/run-charts']({ variable: 'RAIN', domain: 'd01' });
    assert.equal(charts.runs.length, 3);
    assert.equal(charts.runs[0].stats.length, 7);
    const win = R['GET /api/run-charts/window']({ variable: 'RAIN', t0: '2', t1: '4' });
    assert.equal(win.runs[0].steps, 3);
    const pt = R['GET /api/run-charts/point']({ variable: 'T2', lon: '5', lat: '46' });
    assert.equal(pt.runs[0].series.length, 7);

    assert.throws(() => R['POST /api/runs/:id/branch']({}, { config: {} }, { id: 'r1' }), /change at least one/);
    const br = R['POST /api/runs/:id/branch']({}, { config: { microphysics: 'Morrison' } }, { id: 'r1' });
    assert.deepEqual(br.diff.microphysics, ['Thompson', 'Morrison']);
    await wait(() => R['GET /api/state']().runs.find((r) => r.id === br.run).status === 'completed');
    st = R['GET /api/state']();
    assert.equal(st.graph.edges.find((e) => e.target === br.run).source, 'r1');
    assert.equal(st.graph.nodes.find((n) => n.id === br.run).pending, false);

    const sim = R['GET /api/similarity']();
    assert.equal(sim.runs.length, 4);

    assert.throws(() => R['POST /api/ensembles']({}, { members: ['r1'] }), /at least two/);
    const ens = R['POST /api/ensembles']({}, { members: ['r1', 'r2', 'r3', br.run] });
    const stats = R['POST /api/ensembles/:id/statistics']({}, { variable: 'RAIN', statistic: 'std', accumulate: true }, { id: ens.id });
    assert.equal(stats.maps.length, 7);
    const sc = R['POST /api/ensembles/:id/scenario']({}, { variable: 'RAIN', op: '>', threshold: 1, accumulate: true }, { id: ens.id });
    assert.ok(sc.maps.every((m) => m.every((p) => p >= 0 && p <= 1)));

    const rs = R['POST /api/runs/:id/action']({}, { action: 'restart' }, { id: 'r2' });
    assert.equal(rs.status, 'queued');
    const pa = R['POST /api/runs/:id/action']({}, { action: 'pause' }, { id: 'r2' });
    assert.equal(pa.status, 'paused');
    assert.equal(R['POST /api/runs/:id/action']({}, { action: 'cancel' }, { id: 'r2' }).status, 'cancelled');
  } finally {
    app.scheduler.stop();
  }
});
