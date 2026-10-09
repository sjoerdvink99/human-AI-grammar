// tool_3 — numerical weather model.
// No real WRF is available in this environment, so this is a synthetic, deterministic
// model: it integrates an analytic atmosphere (moving pressure systems, diurnal cycle,
// orographic and convective precipitation) and writes one output file per domain and
// output hour, as a real model run would. Physics options and ICBC source change the
// result, so ensembles show spread. Replace runForecast() to wrap a real model.
import fs from 'node:fs/promises';
import path from 'node:path';
import { terrain, gridFor } from '../../shared/region.js';

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ICBC_SHIFT = { GFS: [0, 0, 1.0], 'ECMWF-IFS': [0.35, -0.25, 1.08], ERA5: [-0.3, 0.2, 0.95], ICON: [0.15, 0.45, 1.03] };
const MP = { Kessler: 0.75, WSM6: 1.0, Thompson: 1.1, Morrison: 1.2 };
const CU = { 'Kain-Fritsch': 1.25, 'Betts-Miller-Janjic': 0.85, 'Grell-Freitas': 1.05, None: 0.45 };
const PBL = { YSU: [0.6, 1.0], MYJ: [-0.5, 0.9], MYNN: [0.1, 1.1] };

// Build the model "state": synoptic systems (from start date + ICBC) and run noise (from physics).
export function buildAtmosphere(config) {
  const s = config.settings;
  const startH = Date.parse(s.start) / 3.6e6;
  const day = Math.floor(startH / 24);
  const syn = prng(hashString('syn' + day));
  const shift = ICBC_SHIFT[s.icbc] || [0, 0, 1];
  const systems = [];
  for (let k = 0; k < 3; k++) {
    systems.push({
      lat: 33 + syn() * 15 + shift[0] * (k + 1) * 0.6,
      lon: -6 + syn() * 18 + shift[1] * (k + 1) * 0.6,
      u: 0.25 + syn() * 0.35, // deg/h eastward
      v: (syn() - 0.5) * 0.15,
      depth: (8 + syn() * 16) * shift[2],
      sigma: 2.2 + syn() * 2.5,
      rain: (0.8 + syn() * 2.5) * shift[2],
      t0: startH,
    });
  }
  const noiseRng = prng(hashString(JSON.stringify([s.icbc, s.microphysics, s.cumulus, s.pbl, s.resolution, day])));
  const waves = [];
  for (let k = 0; k < 6; k++) waves.push({ kx: 0.3 + noiseRng() * 1.2, ky: 0.3 + noiseRng() * 1.2, ph: noiseRng() * 6.28, w: noiseRng() * 0.3 });
  return {
    systems, waves, startH,
    mp: MP[s.microphysics] ?? 1, cu: CU[s.cumulus] ?? 1, pbl: PBL[s.pbl] ?? [0, 1],
    sharp: 27 / s.resolution, // finer resolution → more peaked precipitation
  };
}

function noise(atm, lat, lon, t) {
  let n = 0;
  for (const w of atm.waves) n += Math.sin(w.kx * lon + w.ky * lat + w.ph + w.w * t);
  return n / atm.waves.length;
}

export function sample(atm, lat, lon, validH, resKm) {
  const t = validH - atm.startH;
  const elev = terrain(lat, lon);
  const land = elev > 0;
  const landFrac = Math.min(1, Math.max(0, (elev + 150) / 400)); // smooth land/sea transition
  const hgt = Math.max(0, elev);
  let slpDrop = 0, rainSyn = 0, windSyn = 0, moist = 0;
  for (const sy of atm.systems) {
    const clat = sy.lat + sy.v * t, clon = sy.lon + sy.u * t;
    const d2 = (lat - clat) ** 2 + ((lon - clon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    const g = Math.exp(-d2 / (2 * sy.sigma ** 2));
    slpDrop += sy.depth * g;
    windSyn += (sy.depth * Math.sqrt(d2) / sy.sigma ** 2) * g * 1.6;
    const narrow = sy.sigma * (0.75 - 0.08 * Math.log(atm.sharp + 1));
    rainSyn += sy.rain * Math.exp(-d2 / (2 * narrow ** 2));
    moist += g;
  }
  const n = noise(atm, lat, lon, t);
  const localHour = (((validH + lon / 15) % 24) + 24) % 24;
  const diurnal = Math.sin((2 * Math.PI * (localHour - 9)) / 24);
  const slp = 1016 - slpDrop + 1.5 * n;
  const wspd = Math.max(0, 3 + windSyn + 1.5 * n + (land ? 0 : 2) + hgt / 1500);
  const t2 = 24 - 0.75 * (lat - 30) - (6.5 * hgt) / 1000 + (land ? 6 : 2.5) * diurnal * atm.pbl[1] + atm.pbl[0] - 2.5 * moist + 1.2 * n;
  const rh = Math.min(100, Math.max(5, 55 + 35 * moist - 12 * diurnal * (land ? 1 : 0.3) + 8 * n + (land ? 0 : 12)));
  const orog = 1 + hgt / 1200;
  let conv = 0;
  if (landFrac > 0) {
    const trig = Math.max(0, diurnal) * (0.5 + moist) * (0.6 + n);
    conv = landFrac * Math.max(0, trig - 0.35) * 6 * atm.cu * Math.pow(atm.sharp, 0.3);
  }
  let precip = (rainSyn * orog * atm.mp * (0.85 + 0.3 * n)) - 0.35 + conv;
  precip = precip < 0.05 ? 0 : precip;
  return { PRECIP: precip, T2: t2, WSPD10: wspd, RH2: rh, SLP: slp };
}

export const VAR_NAMES = ['PRECIP', 'T2', 'WSPD10', 'RH2', 'SLP'];

export function computeDomainHour(atm, domain, validH) {
  const g = domain.grid;
  const vars = Object.fromEntries(VAR_NAMES.map((v) => [v, new Array(g.nx * g.ny)]));
  for (let j = 0; j < g.ny; j++) {
    const lat = g.lat0 + j * g.dlat;
    for (let i = 0; i < g.nx; i++) {
      const lon = g.lon0 + i * g.dlon;
      const s = sample(atm, lat, lon, validH, domain.resolution);
      for (const v of VAR_NAMES) vars[v][j * g.nx + i] = Math.round(s[v] * 100) / 100;
    }
  }
  return vars;
}

export function outputPath(dataDir, runId, domainId, hour) {
  return path.join(dataDir, 'runs', runId, domainId, `hour_${String(hour).padStart(3, '0')}.json`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Integrate from `fromHour` to the end of the forecast, writing one file per domain per hour.
// Throws on abort or (simulated) numerical failure.
export async function runForecast(config, opts) {
  const { dataDir, fromHour = 0, shouldAbort = () => false, onHour = () => {}, msPerHour = 600, failAtHour = null } = opts;
  const atm = buildAtmosphere(config);
  const duration = config.settings.duration;
  for (let h = fromHour; h <= duration; h++) {
    if (shouldAbort()) throw Object.assign(new Error('aborted'), { aborted: true });
    if (failAtHour !== null && h === failAtHour) throw new Error(`CFL violation at forecast hour ${h} (simulated numerical instability)`);
    const validH = atm.startH + h;
    for (const d of config.domains) {
      const vars = computeDomainHour(atm, d, validH);
      const file = outputPath(dataDir, config.id, d.id, h);
      await fs.mkdir(path.dirname(file), { recursive: true });
      // write-then-rename so readers (tool_1 extraction) never see a half-written file
      await fs.writeFile(file + '.tmp', JSON.stringify({ run: config.id, domain: d.id, hour: h, valid: new Date(validH * 3.6e6).toISOString(), grid: d.grid, vars }));
      await fs.rename(file + '.tmp', file);
    }
    onHour(h);
    await sleep(msPerHour);
  }
}

export { gridFor };
