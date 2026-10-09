// tool_1 compose: run_settings + domain_regions -> simulation_config
// tool_1 compose / modify: runs_graph
import { WORLD } from './terrain.js';

export const PHYSICS = {
  microphysics: ['Thompson', 'WSM6', 'Morrison', 'Kessler'],
  cumulus: ['Kain-Fritsch', 'Grell-Freitas', 'none'],
  pbl: ['YSU', 'MYJ', 'MYNN'],
};

const MAX_DOMAINS = 3;
const NEST_RATIO = 3;

function num(v, name, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${name} must be a number between ${lo} and ${hi}`);
  return n;
}

function oneOf(v, name, set) {
  if (!set.includes(v)) throw new Error(`${name} must be one of ${set.join(', ')}`);
  return v;
}

function normBox(r) {
  const b = {
    lon0: Math.min(r.lon0, r.lon1), lon1: Math.max(r.lon0, r.lon1),
    lat0: Math.min(r.lat0, r.lat1), lat1: Math.max(r.lat0, r.lat1),
  };
  for (const k of Object.keys(b)) b[k] = Math.round(Number(b[k]) * 100) / 100;
  if (Object.values(b).some((x) => !Number.isFinite(x))) throw new Error('domain region has invalid coordinates');
  return b;
}

const inside = (a, b) => a.lon0 >= b.lon0 && a.lon1 <= b.lon1 && a.lat0 >= b.lat0 && a.lat1 <= b.lat1;

/** Grid dimensions for a bbox at a resolution in km (clamped for the emulator). */
export function gridFor(bbox, dx_km) {
  const latMid = (bbox.lat0 + bbox.lat1) / 2;
  const wKm = (bbox.lon1 - bbox.lon0) * 111.32 * Math.cos((latMid * Math.PI) / 180);
  const hKm = (bbox.lat1 - bbox.lat0) * 110.57;
  const clamp = (n) => Math.max(8, Math.min(64, Math.round(n)));
  return { nx: clamp(wKm / dx_km), ny: clamp(hKm / dx_km) };
}

/** Validate and normalise the domain set: the first region is d01, the rest are nests inside it. */
export function composeDomains(regions, dx_km) {
  if (!Array.isArray(regions) || regions.length === 0) throw new Error('select at least one domain region on the map');
  if (regions.length > MAX_DOMAINS) throw new Error(`at most ${MAX_DOMAINS} domains are supported`);
  const domains = [];
  regions.forEach((r, k) => {
    const bbox = normBox(r);
    if (bbox.lon1 - bbox.lon0 < 1 || bbox.lat1 - bbox.lat0 < 1) throw new Error(`domain d0${k + 1} must be at least 1°×1°`);
    if (!inside(bbox, WORLD)) throw new Error(`domain d0${k + 1} must lie inside the map`);
    let parent = null, dx = dx_km;
    if (k > 0) {
      // nest inside the smallest earlier domain that contains it
      const host = [...domains].reverse().find((d) => inside(bbox, d.bbox));
      if (!host) throw new Error(`domain d0${k + 1} must lie inside d01`);
      parent = host.id;
      dx = host.dx_km / NEST_RATIO;
    }
    const g = gridFor(bbox, dx);
    domains.push({ id: `d0${k + 1}`, parent, bbox, dx_km: Math.round(dx * 100) / 100, nx: g.nx, ny: g.ny });
  });
  return domains;
}

let cfgCounter = 0;

/** run_settings + domain_regions -> simulation_config_1 */
export function composeConfig(runSettings, domainRegions) {
  const s = runSettings || {};
  const start = new Date(s.start);
  if (Number.isNaN(start.getTime())) throw new Error('start must be a valid date/time');
  const dx_km = num(s.dx_km, 'dx_km', 3, 50);
  const config = {
    id: `cfg${++cfgCounter}`,
    version: 1,
    start: start.toISOString(),
    duration_h: Math.round(num(s.duration_h, 'duration_h', 3, 72)),
    output_interval_h: 1,
    dx_km,
    microphysics: oneOf(s.microphysics, 'microphysics', PHYSICS.microphysics),
    cumulus: oneOf(s.cumulus, 'cumulus', PHYSICS.cumulus),
    pbl: oneOf(s.pbl, 'pbl', PHYSICS.pbl),
    members: Math.round(num(s.members, 'members', 1, 10)),
    perturbation: num(s.perturbation, 'perturbation', 0, 1),
    seed: Math.round(num(s.seed ?? 1, 'seed', 0, 1e6)),
    domains: composeDomains(domainRegions, dx_km),
  };
  return config;
}

/** Per-member effective config derived from an experiment config. */
export function memberConfig(config, member) {
  const { members, ...rest } = config;
  return { ...rest, member, member_seed: config.seed * 1000 + member };
}

const EDITABLE = ['start', 'duration_h', 'microphysics', 'cumulus', 'pbl', 'perturbation', 'member_seed'];

/** Process 4, human modify: simulation_config_1 -> simulation_config_2 (domains are locked). */
export function modifyConfig(parentCfg, edits) {
  const next = { ...parentCfg, id: `cfg${++cfgCounter}`, version: (parentCfg.version || 1) + 1, derived_from: parentCfg.id };
  for (const k of EDITABLE) if (edits && edits[k] !== undefined) next[k] = edits[k];
  const d = new Date(next.start);
  if (Number.isNaN(d.getTime())) throw new Error('start must be a valid date/time');
  next.start = d.toISOString();
  next.duration_h = Math.round(num(next.duration_h, 'duration_h', 3, 72));
  oneOf(next.microphysics, 'microphysics', PHYSICS.microphysics);
  oneOf(next.cumulus, 'cumulus', PHYSICS.cumulus);
  oneOf(next.pbl, 'pbl', PHYSICS.pbl);
  next.perturbation = num(next.perturbation, 'perturbation', 0, 1);
  next.member_seed = Math.round(num(next.member_seed, 'member_seed', 0, 1e9));
  const diff = {};
  for (const k of EDITABLE) if (String(next[k]) !== String(parentCfg[k])) diff[k] = [parentCfg[k], next[k]];
  if (Object.keys(diff).length === 0) throw new Error('change at least one setting to branch a new run');
  return { config: next, diff };
}

/** runs_graph: experiments and runs as nodes, "derived from" as edges. */
export class RunsGraph {
  constructor() { this.nodes = []; this.edges = []; this.version = 1; }

  /** Process 1, tool_1 compose: add an experiment and its member runs. */
  addExperiment(exp, runs) {
    this.nodes.push({ id: exp.id, kind: 'experiment', label: exp.label, parent: null });
    for (const r of runs) {
      this.nodes.push({ id: r.id, kind: 'run', label: r.label, parent: exp.id, experiment: exp.id, summary: null });
      this.edges.push({ source: exp.id, target: r.id, diff: { member: [null, r.config.member] } });
    }
  }

  /** Process 4: register the branched run as pending until its outputs exist. */
  addPendingBranch(parentId, run, diff) {
    this.nodes.push({ id: run.id, kind: 'run', label: run.label, parent: parentId, experiment: run.experiment, summary: null, pending: true });
    this.edges.push({ source: parentId, target: run.id, diff });
  }

  /** tool_1 modify: attach an output summary to a run node; runs_graph_n -> runs_graph_n+1. */
  attachOutputs(runId, summary) {
    const n = this.nodes.find((x) => x.id === runId);
    if (!n) return;
    n.summary = summary;
    n.pending = false;
    this.version += 1;
  }

  toJSON() { return { version: this.version, nodes: this.nodes, edges: this.edges }; }
}
