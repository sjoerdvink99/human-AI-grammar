// tool_1 — processes 6–8: ensemble composition, ensemble_fields, ensemble_statistics,
// scenario_probabilities.
import { gridFor } from '../../shared/region.js';
import { extractFieldData, AGG } from './extract.js';

export const ENSEMBLE_STATS = ['mean', 'median', 'std', 'min', 'max', 'range'];

// [tool_1 compose] ensemble_members → ensemble
export function composeEnsemble(store, { name, members }) {
  if (!Array.isArray(members) || members.length < 2) throw new Error('an ensemble needs at least two member runs');
  const uniq = [...new Set(members)];
  for (const m of uniq) if (!store.run(m)) throw new Error(`unknown run ${m}`);
  const id = `ens${String(Object.keys(store.state.ensembles).length + 1).padStart(2, '0')}_${Date.now().toString(36).slice(-4)}`;
  const ens = { id, name: (name || '').trim() || `Ensemble ${Object.keys(store.state.ensembles).length + 1}`, members: uniq, created: new Date().toISOString() };
  store.state.ensembles[id] = ens;
  store.save();
  return ens;
}

const r3 = (x) => Math.round(x * 1000) / 1000;

// [tool_1 extract] ensemble + simulation_outputs → ensemble_fields.
// Members' d01 fields are resampled (nearest neighbour) to a common grid covering the
// intersection of their d01 domains at the coarsest member resolution, aligned by valid time.
export function buildEnsembleFields(store, ens, variable) {
  const runs = ens.members.map((id) => store.run(id)).filter(Boolean);
  const boxes = runs.map((r) => r.config.domains[0].box);
  const box = {
    latMin: Math.max(...boxes.map((b) => b.latMin)), latMax: Math.min(...boxes.map((b) => b.latMax)),
    lonMin: Math.max(...boxes.map((b) => b.lonMin)), lonMax: Math.min(...boxes.map((b) => b.lonMax)),
  };
  if (box.latMin >= box.latMax || box.lonMin >= box.lonMax) throw new Error('the member runs\' outer domains do not overlap');
  const res = Math.max(...runs.map((r) => r.config.domains[0].resolution));
  const grid = gridFor(box, res);
  const fds = runs.map((r) => extractFieldData(store.dataDir, r.config.id, 'd01', variable));
  const valid = [...new Set(fds.flatMap((f) => f.valid))].sort();
  const cells = grid.nx * grid.ny;
  const values = fds.map((fd) => {
    const byValid = new Map(fd.valid.map((v, k) => [v, fd.values[k]]));
    if (!fd.grid) return valid.map(() => null);
    const g = fd.grid;
    const idx = new Array(cells);
    for (let j = 0; j < grid.ny; j++) for (let i = 0; i < grid.nx; i++) {
      const lat = grid.lat0 + j * grid.dlat, lon = grid.lon0 + i * grid.dlon;
      const si = Math.min(g.nx - 1, Math.max(0, Math.round((lon - g.lon0) / g.dlon)));
      const sj = Math.min(g.ny - 1, Math.max(0, Math.round((lat - g.lat0) / g.dlat)));
      idx[j * grid.nx + i] = sj * g.nx + si;
    }
    return valid.map((v) => { const src = byValid.get(v); return src ? idx.map((k) => src[k]) : null; });
  });
  const available = valid.map((_, t) => values.filter((m) => m[t]).length);
  return { ensembleId: ens.id, variable, members: runs.map((r) => ({ id: r.config.id, name: r.config.name, status: r.status })), grid, box, valid, values, available };
}

export function fieldsSummary(ef) {
  return { ensembleId: ef.ensembleId, variable: ef.variable, members: ef.members, grid: ef.grid, box: ef.box, valid: ef.valid, available: ef.available,
    memberHours: ef.values.map((m) => m.filter(Boolean).length) };
}

function latRowMeans(field, grid) {
  const out = new Array(grid.ny);
  for (let j = 0; j < grid.ny; j++) { let s = 0; for (let i = 0; i < grid.nx; i++) s += field[j * grid.nx + i]; out[j] = r3(s / grid.nx); }
  return out;
}

// [tool_1 execute] ensemble_fields + statistic_settings → ensemble_statistics,
// with the map aggregated over ensemble_time (window of time indices).
export function ensembleStatistics(ef, { statistic = 'mean', windowAgg = 'mean', t0 = null, t1 = null } = {}) {
  const agg = AGG[statistic] || AGG.mean;
  const cells = ef.grid.nx * ef.grid.ny;
  const T = ef.valid.length;
  const statFields = ef.valid.map((_, t) => {
    const ms = ef.values.map((m) => m[t]).filter(Boolean);
    if (!ms.length) return null;
    const f = new Array(cells);
    for (let c = 0; c < cells; c++) f[c] = agg(ms.map((m) => m[c]));
    return f;
  });
  const memberMatrix = ef.values.map((m) => m.map((f) => (f ? r3(AGG.mean(f)) : null)));
  const latMatrix = statFields.map((f) => (f ? latRowMeans(f, ef.grid) : null)); // time × lat
  const a = Math.max(0, Math.min(T - 1, t0 ?? 0)), b = Math.max(a, Math.min(T - 1, t1 ?? T - 1));
  const wAgg = AGG[windowAgg] || AGG.mean;
  const map = new Array(cells).fill(null);
  for (let c = 0; c < cells; c++) {
    const col = [];
    for (let t = a; t <= b; t++) if (statFields[t]) col.push(statFields[t][c]);
    map[c] = col.length ? r3(wAgg(col)) : null;
  }
  return { ensembleId: ef.ensembleId, variable: ef.variable, statistic, windowAgg, grid: ef.grid, valid: ef.valid, available: ef.available, members: ef.members, memberMatrix, latMatrix, window: [a, b], map };
}

const OPS = { '>=': (x, y) => x >= y, '<=': (x, y) => x <= y };

// [tool_1 execute] ensemble_fields + scenario → scenario_probabilities.
// For PRECIP the value is accumulated over the trailing `accumHours`; other variables use the
// mean over that window. Probability = fraction of members (with output at that time) meeting it.
export function scenarioProbabilities(ef, scenario, { timeIndex = null } = {}) {
  const op = OPS[scenario.op];
  if (!op) throw new Error('scenario operator must be >= or <=');
  const thr = Number(scenario.threshold);
  if (!Number.isFinite(thr)) throw new Error('scenario threshold must be a number');
  const acc = Math.max(1, Math.min(24, Math.round(Number(scenario.accumHours) || 1)));
  const from = scenario.from ? Date.parse(scenario.from) : -Infinity;
  const to = scenario.to ? Date.parse(scenario.to) : Infinity;
  if (from > to) throw new Error('scenario time window start must be before its end');
  const cells = ef.grid.nx * ef.grid.ny;
  const tIdx = ef.valid.map((v, t) => [Date.parse(v), t]).filter(([ms]) => ms >= from && ms <= to).map(([, t]) => t);
  const isPrecip = ef.variable === 'PRECIP';
  const exceed = ef.values.map((m) => tIdx.map((t) => {
    if (t - acc + 1 < 0) return null; // not enough history for the accumulation window
    const win = []; for (let k = t - acc + 1; k <= t; k++) { if (!m[k]) return null; win.push(m[k]); }
    const out = new Uint8Array(cells);
    for (let c = 0; c < cells; c++) {
      let s = 0; for (const f of win) s += f[c];
      out[c] = op(isPrecip ? s : s / win.length, thr) ? 1 : 0;
    }
    return out;
  }));
  const probFields = tIdx.map((_, k) => {
    const ms = exceed.map((m) => m[k]).filter(Boolean);
    if (!ms.length) return null;
    const f = new Array(cells);
    for (let c = 0; c < cells; c++) { let s = 0; for (const m of ms) s += m[c]; f[c] = r3(s / ms.length); }
    return f;
  });
  const nMembers = tIdx.map((_, k) => exceed.filter((m) => m[k]).length);
  const latMatrix = probFields.map((f) => (f ? latRowMeans(f, ef.grid) : null));
  const memberMatrix = exceed.map((m) => m.map((x) => (x ? r3(x.reduce((s, v) => s + v, 0) / cells) : null)));
  const anyMap = new Array(cells).fill(0);
  const contributing = exceed.filter((m) => m.some(Boolean));
  for (let c = 0; c < cells; c++) {
    let n = 0; for (const m of contributing) if (m.some((x) => x && x[c])) n++;
    anyMap[c] = contributing.length ? r3(n / contributing.length) : null;
  }
  const sel = timeIndex === null ? probFields.findIndex(Boolean) : Math.max(0, Math.min(tIdx.length - 1, timeIndex));
  return {
    ensembleId: ef.ensembleId, variable: ef.variable, scenario: { ...scenario, threshold: thr, accumHours: acc }, grid: ef.grid, members: ef.members,
    valid: tIdx.map((t) => ef.valid[t]), nMembers, latMatrix, memberMatrix, anyMap,
    timeIndex: sel, mapAt: sel >= 0 ? probFields[sel] : null,
  };
}
