// tool_1 — process 2: extract field_data from simulation_outputs and compute field_statistics.
// Reads only finished output files, so extraction never interrupts a running model.
import fs from 'node:fs';
import path from 'node:path';

const cache = new Map(); // file path → parsed output (output files are immutable once written)
const CACHE_MAX = 4000;

export function readOutput(file) {
  if (cache.has(file)) return cache.get(file);
  const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(file, obj);
  return obj;
}

// simulation_outputs: list of available output files for one run/domain, sorted by hour
export function listOutputs(dataDir, runId, domainId) {
  const dir = path.join(dataDir, 'runs', runId, domainId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /^hour_\d+\.json$/.test(f)).sort().map((f) => path.join(dir, f));
}

// [tool_1 extract] simulation_outputs → field_data (time × cell table for one variable)
export function extractFieldData(dataDir, runId, domainId, variable) {
  const files = listOutputs(dataDir, runId, domainId);
  const rows = files.map(readOutput);
  if (!rows.length) return { runId, domainId, variable, grid: null, hours: [], valid: [], values: [] };
  if (!(variable in rows[0].vars)) throw new Error(`unknown variable ${variable}`);
  return {
    runId, domainId, variable, grid: rows[0].grid,
    hours: rows.map((r) => r.hour), valid: rows.map((r) => r.valid), values: rows.map((r) => r.vars[variable]),
  };
}

export const AGG = {
  mean: (a) => a.reduce((s, x) => s + x, 0) / a.length,
  max: (a) => a.reduce((m, x) => (x > m ? x : m), -Infinity),
  min: (a) => a.reduce((m, x) => (x < m ? x : m), Infinity),
  sum: (a) => a.reduce((s, x) => s + x, 0),
  p90: (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(0.9 * s.length))]; },
  median: (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; },
  std: (a) => { const m = AGG.mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); },
  range: (a) => AGG.max(a) - AGG.min(a),
};
export const SPATIAL_AGGS = ['mean', 'max', 'min', 'p90'];
export const TEMPORAL_AGGS = ['mean', 'max', 'min', 'sum'];

const r2 = (x) => Math.round(x * 100) / 100;

// [tool_1 execute] field_data → field_statistics, parameterised by display_settings,
// time_window ([t0, t1] indices) and grid_point ({i, j}).
export function computeFieldStatistics(fd, { spatialAgg = 'mean', temporalAgg = 'mean', t0 = null, t1 = null, point = null } = {}) {
  const n = fd.values.length;
  if (!n) return { ...fd, values: undefined, series: [], map: [], window: null, pointSeries: null };
  const sAgg = AGG[spatialAgg] || AGG.mean;
  const tAgg = AGG[temporalAgg] || AGG.mean;
  const series = fd.values.map((v) => r2(sAgg(v)));
  const a = Math.max(0, Math.min(n - 1, t0 ?? 0));
  const b = Math.max(a, Math.min(n - 1, t1 ?? n - 1));
  const cells = fd.values[0].length;
  const map = new Array(cells);
  for (let c = 0; c < cells; c++) {
    const col = [];
    for (let t = a; t <= b; t++) col.push(fd.values[t][c]);
    map[c] = r2(tAgg(col));
  }
  let pointSeries = null;
  if (point && fd.grid && point.i >= 0 && point.j >= 0 && point.i < fd.grid.nx && point.j < fd.grid.ny) {
    const c = point.j * fd.grid.nx + point.i;
    pointSeries = { i: point.i, j: point.j, lat: r2(fd.grid.lat0 + point.j * fd.grid.dlat), lon: r2(fd.grid.lon0 + point.i * fd.grid.dlon), values: fd.values.map((v) => v[c]) };
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of fd.values) for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; }
  return {
    runId: fd.runId, domainId: fd.domainId, variable: fd.variable, grid: fd.grid, hours: fd.hours, valid: fd.valid,
    spatialAgg, temporalAgg, series, window: [a, b], map, pointSeries, valueRange: [lo, hi],
  };
}
