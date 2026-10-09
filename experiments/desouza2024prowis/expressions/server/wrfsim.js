// tool_3 execute: a deterministic synthetic stand-in for the WRF model.
// It produces hourly 2-D fields (T2 °C, RAIN mm/h, WSPD m/s) on every domain grid.
import { elevation, elevationGrid } from './terrain.js';

export const VARIABLES = {
  T2: { name: '2 m temperature', unit: '°C', accumulable: false },
  RAIN: { name: 'Precipitation', unit: 'mm/h', accumulable: true },
  WSPD: { name: '10 m wind speed', unit: 'm/s', accumulable: false },
};

const MP = { Thompson: 1.0, WSM6: 0.9, Morrison: 1.12, Kessler: 0.7 };
const CU = { 'Kain-Fritsch': { r: 1.2, i: 0.9 }, 'Grell-Freitas': { r: 1.0, i: 1.0 }, none: { r: 0.75, i: 1.35 } };
const PBL = { YSU: { diurnal: 1.0, wind: 1.0 }, MYJ: { diurnal: 0.85, wind: 1.1 }, MYNN: { diurnal: 1.1, wind: 0.95 } };

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class WrfSim {
  /** @param {object} config  a member config (see compose.memberConfig) */
  constructor(config) {
    this.config = config;
    this.outputs = { domains: {} };
    this.ready = false;
  }

  /** geogrid: static fields on each domain */
  geogrid() {
    for (const d of this.config.domains) {
      const elev = elevationGrid(d.bbox, d.nx, d.ny);
      this.outputs.domains[d.id] = {
        id: d.id, bbox: d.bbox, nx: d.nx, ny: d.ny, dx_km: d.dx_km,
        land: Array.from(elev, (e) => (e > 0 ? 1 : 0)),
        elev, times: [], vars: { T2: [], RAIN: [], WSPD: [] },
      };
    }
  }

  /** ungrib/metgrid/real: synoptic storm systems (shared seed) perturbed per member */
  real() {
    const c = this.config;
    const d01 = c.domains[0].bbox;
    const w = d01.lon1 - d01.lon0, h = d01.lat1 - d01.lat0;
    const base = rng(c.seed + 17);
    const pert = rng(c.member_seed + 91);
    const a = c.perturbation;
    const n = 4 + Math.floor(base() * 4);
    this.storms = [];
    for (let k = 0; k < n; k++) {
      const p = () => (pert() - 0.5) * 2 * a;
      this.storms.push({
        lon: d01.lon0 - 0.15 * w + base() * 0.7 * w + p() * 0.15 * w,
        lat: d01.lat0 + base() * h + p() * 0.15 * h,
        u: 0.25 + base() * 0.25 + p() * 0.1,
        v: (base() - 0.5) * 0.2 + p() * 0.06,
        r: (0.8 + base() * 1.0) * (1 + p() * 0.2),
        peak: (4 + base() * 11) * (1 + p() * 0.35),
        tp: base() * c.duration_h + p() * 3,
        life: 5 + base() * 12,
      });
    }
    this.tOffset = (pert() - 0.5) * 2 * a * 1.2;
    this.startHour = new Date(c.start).getUTCHours();
    this.ready = true;
  }

  precipAt(lon, lat, t, elev) {
    const mp = MP[this.config.microphysics], cu = CU[this.config.cumulus];
    let p = 0;
    for (const s of this.storms) {
      const cx = s.lon + s.u * t, cy = s.lat + s.v * t;
      const d2 = (lon - cx) ** 2 + (lat - cy) ** 2;
      const r = s.r * cu.r;
      p += s.peak * mp * cu.i * Math.exp(-d2 / (r * r)) * Math.exp(-(((t - s.tp) / s.life) ** 2));
    }
    // orographic enhancement under westerly flow
    const grad = (elev - elevation(lon - 0.2, lat)) / 0.2;
    if (elev > 0 && grad > 0) p += Math.min(3, grad * 0.0012) * (0.5 + Math.min(1, p / 3));
    return p < 0.05 ? 0 : p;
  }

  /** wrf: integrate one output hour on every domain */
  step(t) {
    const c = this.config, pbl = PBL[c.pbl];
    for (const d of c.domains) {
      const o = this.outputs.domains[d.id];
      const T2 = new Float32Array(d.nx * d.ny), RAIN = new Float32Array(d.nx * d.ny), WSPD = new Float32Array(d.nx * d.ny);
      for (let j = 0; j < d.ny; j++) {
        const lat = d.bbox.lat0 + (j + 0.5) * (d.bbox.lat1 - d.bbox.lat0) / d.ny;
        for (let i = 0; i < d.nx; i++) {
          const lon = d.bbox.lon0 + (i + 0.5) * (d.bbox.lon1 - d.bbox.lon0) / d.nx;
          const k = j * d.nx + i, e = o.elev[k], land = e > 0;
          const p = this.precipAt(lon, lat, t, e);
          const local = (this.startHour + t + lon / 15 + 48) % 24;
          const amp = (land ? 5 : 1.5) * pbl.diurnal;
          T2[k] = 24 - 0.55 * (lat - 35) - 0.0065 * Math.max(e, 0) + amp * Math.sin((2 * Math.PI * (local - 9)) / 24) - 0.6 * Math.min(p, 8) + this.tOffset;
          RAIN[k] = p;
          WSPD[k] = ((6 + 0.002 * Math.max(e, 0)) * (land ? 1 : 1.3) + 1.5 * Math.sqrt(p) + Math.sin((2 * Math.PI * (local - 12)) / 24)) * pbl.wind;
        }
      }
      o.times.push(t);
      o.vars.T2.push(T2); o.vars.RAIN.push(RAIN); o.vars.WSPD.push(WSPD);
    }
  }

  reset() { this.outputs = { domains: {} }; this.ready = false; }

  cells() { return this.config.domains.reduce((s, d) => s + d.nx * d.ny, 0); }
}
