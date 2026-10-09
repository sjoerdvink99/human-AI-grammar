// tool_1 extract / execute / compose over simulation_outputs.
import { VARIABLES } from './wrfsim.js';

const r2 = (x) => Math.round(x * 100) / 100;

function checkVar(v) {
  if (!VARIABLES[v]) throw new Error(`variable must be one of ${Object.keys(VARIABLES).join(', ')}`);
  return v;
}

/** Process 2, tool_1 extract: simulation_outputs -> field_data (one variable, one domain, per run). */
export function extractField(runs, variable, domainId) {
  checkVar(variable);
  const rows = [];
  for (const r of runs) {
    const d = r.sim?.outputs.domains[domainId];
    if (!d || d.times.length === 0) continue;
    rows.push({ run: r.id, label: r.label, bbox: d.bbox, nx: d.nx, ny: d.ny, land: d.land, times: d.times.slice(), frames: d.vars[variable].slice(0, d.times.length) });
  }
  return { variable, domain: domainId, rows };
}

function frameStats(f) {
  let s = 0, mn = Infinity, mx = -Infinity;
  for (const v of f) { s += v; if (v < mn) mn = v; if (v > mx) mx = v; }
  return { mean: s / f.length, min: mn, max: mx };
}

/** Process 2, tool_1 execute: field_data -> field_statistics (per run, per time: mean/min/max). */
export function fieldStatistics(fieldData) {
  return fieldData.rows.map((row) => ({
    run: row.run,
    series: row.frames.map((f, k) => {
      const s = frameStats(f);
      return { t: row.times[k], mean: r2(s.mean), min: r2(s.min), max: r2(s.max) };
    }),
  }));
}

/** Aggregate frames over [t0, t1]: sum for accumulable variables, mean otherwise. */
export function windowAggregate(row, variable, t0, t1) {
  const acc = VARIABLES[variable].accumulable;
  const out = new Float64Array(row.nx * row.ny);
  let n = 0;
  row.times.forEach((t, k) => {
    if (t < t0 || t > t1) return;
    n++;
    const f = row.frames[k];
    for (let i = 0; i < f.length; i++) out[i] += f[i];
  });
  if (!acc && n > 0) for (let i = 0; i < out.length; i++) out[i] /= n;
  return { aggregate: acc ? 'sum' : 'mean', steps: n, map: Array.from(out, r2) };
}

export function lonLatToIndex(row, lon, lat) {
  const { bbox, nx, ny } = row;
  if (lon < bbox.lon0 || lon > bbox.lon1 || lat < bbox.lat0 || lat > bbox.lat1) return null;
  const i = Math.min(nx - 1, Math.floor(((lon - bbox.lon0) / (bbox.lon1 - bbox.lon0)) * nx));
  const j = Math.min(ny - 1, Math.floor(((lat - bbox.lat0) / (bbox.lat1 - bbox.lat0)) * ny));
  return { i, j, k: j * nx + i };
}

/** Time series of a variable at a grid point (grid_point selection). */
export function pointSeries(row, lon, lat) {
  const idx = lonLatToIndex(row, lon, lat);
  if (!idx) return null;
  return { ...idx, series: row.frames.map((f, k) => ({ t: row.times[k], value: r2(f[idx.k]) })) };
}

const FEAT = 12;

/** Process 5, tool_1 extract: outputs -> precip_features (accumulated rain on a 12×12 grid over d01). */
export function precipFeatures(runs) {
  const feats = [];
  for (const r of runs) {
    const d = r.sim?.outputs.domains.d01;
    if (!d || d.times.length < 2) continue;
    const acc = new Float64Array(d.nx * d.ny);
    for (const f of d.vars.RAIN) for (let i = 0; i < f.length; i++) acc[i] += f[i];
    const v = [];
    for (let j = 0; j < FEAT; j++) for (let i = 0; i < FEAT; i++) {
      const gi = Math.floor(((i + 0.5) / FEAT) * d.nx), gj = Math.floor(((j + 0.5) / FEAT) * d.ny);
      v.push(acc[gj * d.nx + gi]);
    }
    const total = acc.reduce((s, x) => s + x, 0) / acc.length;
    feats.push({ run: r.id, vector: v, mean_accumulated: r2(total), max_accumulated: r2(Math.max(...acc)), hours: d.times.length - 1 });
  }
  return feats;
}

/** Process 5, tool_1 translate: precip_features -> run_coordinates (PCA to 2-D via the Gram matrix). */
export function pca2(features) {
  const n = features.length;
  if (n === 0) return { coords: [], explained: [] };
  if (n === 1) return { coords: [{ run: features[0].run, x: 0, y: 0 }], explained: [1, 0] };
  const dim = features[0].vector.length;
  const mean = new Array(dim).fill(0);
  for (const f of features) f.vector.forEach((v, i) => (mean[i] += v / n));
  const X = features.map((f) => f.vector.map((v, i) => v - mean[i]));
  const G = X.map((a) => X.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)));
  const trace = G.reduce((s, row, i) => s + row[i], 0) || 1;
  const comps = [];
  const M = G.map((row) => row.slice());
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: n }, (_, i) => 1 + ((i * 7919) % 13) / 13);
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = M.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.hypot(...w) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    comps.push({ v, lambda });
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i][j] -= lambda * v[i] * v[j];
  }
  return {
    coords: features.map((f, i) => ({ run: f.run, x: r2(comps[0].v[i] * Math.sqrt(comps[0].lambda)), y: r2(comps[1].v[i] * Math.sqrt(Math.max(0, comps[1].lambda))) })),
    explained: comps.map((c) => r2(c.lambda / trace)),
  };
}

let ensCounter = 0;

/** Process 6, tool_1 compose: ensemble_members -> ensemble (record). */
export function composeEnsemble(members, name) {
  if (!Array.isArray(members) || members.length < 2) throw new Error('select at least two runs as ensemble members');
  const ids = new Set();
  for (const r of members) {
    if (ids.has(r.id)) throw new Error(`run ${r.id} selected twice`);
    ids.add(r.id);
  }
  const notDone = members.filter((r) => r.status !== 'completed');
  if (notDone.length) throw new Error(`ensemble members must be completed runs (not: ${notDone.map((r) => r.id).join(', ')})`);
  const d0 = members[0].sim.outputs.domains.d01;
  for (const r of members) {
    const d = r.sim.outputs.domains.d01;
    if (d.nx !== d0.nx || d.ny !== d0.ny || JSON.stringify(d.bbox) !== JSON.stringify(d0.bbox))
      throw new Error(`run ${r.id} has a different d01 grid; ensemble members must share the domain`);
  }
  const hours = Math.min(...members.map((r) => r.sim.outputs.domains.d01.times.length));
  return {
    id: `ens${++ensCounter}`,
    name: name || `Ensemble ${ensCounter}`,
    members: members.map((r) => r.id),
    domain: 'd01',
    grid: { bbox: d0.bbox, nx: d0.nx, ny: d0.ny },
    land: d0.land,
    times: d0.times.slice(0, hours),
    created: new Date().toISOString(),
  };
}

/** Process 7, tool_1 extract: ensemble + outputs -> ensemble_fields. */
export function ensembleFields(ensemble, runsById, variable, accumulate = false) {
  checkVar(variable);
  const T = ensemble.times.length;
  const members = ensemble.members.map((id) => {
    const d = runsById.get(id).sim.outputs.domains.d01;
    let frames = d.vars[variable].slice(0, T);
    if (accumulate && VARIABLES[variable].accumulable) {
      const acc = new Float64Array(d.nx * d.ny);
      frames = frames.map((f) => { for (let i = 0; i < f.length; i++) acc[i] += f[i]; return Float64Array.from(acc); });
    }
    return { run: id, frames };
  });
  return { variable, accumulate: !!accumulate && VARIABLES[variable].accumulable, times: ensemble.times, members };
}

export const STATISTICS = ['mean', 'std', 'min', 'max', 'p10', 'p90'];

function stat(values, s) {
  const n = values.length;
  if (s === 'mean') return values.reduce((a, b) => a + b, 0) / n;
  if (s === 'std') { const m = values.reduce((a, b) => a + b, 0) / n; return Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / n); }
  if (s === 'min') return Math.min(...values);
  if (s === 'max') return Math.max(...values);
  const sorted = values.slice().sort((a, b) => a - b);
  const q = s === 'p10' ? 0.1 : 0.9;
  const pos = q * (n - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Process 7, tool_1 execute: ensemble_fields + statistic_settings -> ensemble_statistics. */
export function ensembleStatistics(fields, settings) {
  const s = settings.statistic;
  if (!STATISTICS.includes(s)) throw new Error(`statistic must be one of ${STATISTICS.join(', ')}`);
  const cells = fields.members[0].frames[0].length;
  const maps = fields.times.map((_, k) => {
    const out = new Array(cells);
    const vals = new Array(fields.members.length);
    for (let c = 0; c < cells; c++) {
      for (let m = 0; m < fields.members.length; m++) vals[m] = fields.members[m].frames[k][c];
      out[c] = r2(stat(vals, s));
    }
    return out;
  });
  const series = maps.map((m, k) => ({ t: fields.times[k], value: r2(m.reduce((a, b) => a + b, 0) / m.length) }));
  return { statistic: s, variable: fields.variable, accumulate: fields.accumulate, times: fields.times, maps, series };
}

/** Process 8, tool_1 execute: ensemble_fields + scenario -> scenario_probabilities. */
export function scenarioProbabilities(fields, scenario) {
  const thr = Number(scenario.threshold);
  if (!Number.isFinite(thr)) throw new Error('threshold must be a number');
  if (!['>', '<'].includes(scenario.op)) throw new Error('comparison must be > or <');
  const n = fields.members.length;
  const cells = fields.members[0].frames[0].length;
  const maps = fields.times.map((_, k) => {
    const out = new Array(cells).fill(0);
    for (const m of fields.members) {
      const f = m.frames[k];
      for (let c = 0; c < cells; c++) if (scenario.op === '>' ? f[c] > thr : f[c] < thr) out[c] += 1;
    }
    return out.map((x) => r2(x / n));
  });
  const maxMap = new Array(cells).fill(0);
  for (const m of maps) for (let c = 0; c < cells; c++) if (m[c] > maxMap[c]) maxMap[c] = m[c];
  const series = maps.map((m, k) => ({ t: fields.times[k], value: r2(m.filter((p) => p >= 0.5).length / cells) }));
  return { scenario: { ...scenario, threshold: thr }, members: n, times: fields.times, maps, maxMap, series };
}
