// tool_1 — compose simulation_config from run_settings + domain_regions,
// and translate a simulation_config into a workflow (task graph).
import { REGION, OPTIONS, NEST_RATIO, MAX_CELLS_PER_SIDE, gridFor } from '../../shared/region.js';
import { hashString } from '../tool3/weatherModel.js';

export class ValidationError extends Error {}

function inside(inner, outer, margin = 0) {
  return inner.latMin >= outer.latMin + margin && inner.latMax <= outer.latMax - margin &&
    inner.lonMin >= outer.lonMin + margin && inner.lonMax <= outer.lonMax - margin;
}

export function validateRunSettings(rs) {
  const errs = [];
  if (!rs || typeof rs !== 'object') throw new ValidationError('run_settings missing');
  const start = Date.parse(rs.start);
  if (Number.isNaN(start)) errs.push('start must be a valid date/time');
  const duration = Number(rs.duration);
  if (!Number.isInteger(duration) || duration < 3 || duration > 72) errs.push('duration must be an integer between 3 and 72 hours');
  for (const k of ['icbc', 'microphysics', 'cumulus', 'pbl']) if (!OPTIONS[k].includes(rs[k])) errs.push(`${k} must be one of ${OPTIONS[k].join(', ')}`);
  if (!OPTIONS.resolution.includes(Number(rs.resolution))) errs.push(`resolution must be one of ${OPTIONS.resolution.join(', ')} km`);
  if (errs.length) throw new ValidationError(errs.join('; '));
  const d = new Date(start); d.setUTCMinutes(0, 0, 0);
  return { start: d.toISOString(), duration, icbc: rs.icbc, resolution: Number(rs.resolution), microphysics: rs.microphysics, cumulus: rs.cumulus, pbl: rs.pbl };
}

export function validateDomains(regions, resolution) {
  if (!Array.isArray(regions) || regions.length < 1) throw new ValidationError('draw at least one domain (d01) on the map');
  if (regions.length > 3) throw new ValidationError('at most 3 nested domains are supported');
  const out = [];
  regions.forEach((r, k) => {
    const box = {
      latMin: +Math.min(r.latMin, r.latMax).toFixed(3), latMax: +Math.max(r.latMin, r.latMax).toFixed(3),
      lonMin: +Math.min(r.lonMin, r.lonMax).toFixed(3), lonMax: +Math.max(r.lonMin, r.lonMax).toFixed(3),
    };
    if ([box.latMin, box.latMax, box.lonMin, box.lonMax].some((v) => !Number.isFinite(v))) throw new ValidationError(`domain d0${k + 1} has invalid coordinates`);
    if (k === 0 && !inside(box, REGION)) throw new ValidationError('d01 must lie within the region covered by the ICBC data');
    if (k > 0 && !inside(box, out[k - 1].box, out[k - 1].resolution / 111)) throw new ValidationError(`d0${k + 1} must lie inside d0${k} (with one parent cell margin)`);
    const res = +(resolution / NEST_RATIO ** k).toFixed(3);
    const grid = gridFor(box, res);
    if (grid.nx < 4 || grid.ny < 4) throw new ValidationError(`d0${k + 1} is too small for ${res} km resolution`);
    if (grid.nx > MAX_CELLS_PER_SIDE || grid.ny > MAX_CELLS_PER_SIDE) throw new ValidationError(`d0${k + 1} has ${grid.nx}×${grid.ny} cells at ${res} km; the limit is ${MAX_CELLS_PER_SIDE} per side — draw it smaller or use a coarser resolution`);
    out.push({ id: `d0${k + 1}`, box, resolution: res, grid });
  });
  return out;
}

// [tool_1 compose] run_settings + domain_regions → simulation_config
export function composeSimulationConfig(runSettings, domainRegions, { id, parentId = null, name = null } = {}) {
  const settings = validateRunSettings(runSettings);
  const domains = validateDomains(domainRegions, settings.resolution);
  return { id, name: name || id, parentId, created: new Date().toISOString(), settings, domains };
}

function keys(config) {
  const s = config.settings;
  const geogrid = hashString(JSON.stringify(config.domains.map((d) => [d.box, d.resolution]))).toString(36);
  const ungrib = hashString(JSON.stringify([s.icbc, s.start, s.duration])).toString(36);
  const metgrid = hashString(geogrid + ungrib).toString(36);
  return { geogrid, ungrib, metgrid, real: metgrid };
}

// [tool_1 translate] simulation_config → workflow. Preprocessing whose inputs are unchanged
// is reused from a compatible earlier run (the parent first, then any other run).
export function translateToWorkflow(config, candidates = []) {
  const k = keys(config);
  const spec = [
    { id: 'geogrid', label: 'geogrid (static fields)', deps: [], key: k.geogrid, dur: 1 },
    { id: 'ungrib', label: `ungrib (${config.settings.icbc} ICBC)`, deps: [], key: k.ungrib, dur: 1.5 },
    { id: 'metgrid', label: 'metgrid (interpolation)', deps: ['geogrid', 'ungrib'], key: k.metgrid, dur: 1.5 },
    { id: 'real', label: 'real (initial & boundary)', deps: ['metgrid'], key: k.real, dur: 1 },
    { id: 'wrf', label: `wrf (${config.domains.length} domain${config.domains.length > 1 ? 's' : ''}, ${config.settings.duration} h)`, deps: ['real'], key: null, dur: null },
  ];
  const nodes = spec.map((t) => {
    let reuseFrom = null;
    if (t.key) {
      for (const c of candidates) {
        const ck = keys(c.config);
        const done = c.tasks?.find((x) => x.id === t.id && (x.status === 'completed' || x.status === 'reused'));
        if (ck[t.id] === t.key && done) { reuseFrom = c.config.id; break; }
      }
    }
    return { id: t.id, label: t.label, key: t.key, durationS: t.dur, reuseFrom };
  });
  // A task can only be reused if everything it depends on is reused too.
  for (const n of nodes) {
    const spec_ = spec.find((s) => s.id === n.id);
    if (n.reuseFrom && spec_.deps.some((d) => !nodes.find((x) => x.id === d).reuseFrom)) n.reuseFrom = null;
  }
  const edges = spec.flatMap((t) => t.deps.map((d) => ({ from: d, to: t.id })));
  return { runId: config.id, nodes, edges };
}
