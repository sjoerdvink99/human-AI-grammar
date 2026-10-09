// Simulated-annealing colormap optimizer: implements the design's
//   P1 [tool generate]  generateFromPreferences
//   P2/P4/P5 [tool modify]  reoptimize
//   P3 [tool generate]  ideate
import type { Curve, Lab, Preference, Settings } from '../types';
import { clipToGamut, deltaE2000, deltaE76, gamutExcess, hexToLab, labToLch, lchToLab } from './color';
import { curveFromLabs, curveLabs, evenT, sampleLabs } from './colormap';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number) {
  const u = Math.max(rand(), 1e-12), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const N_SAMPLES = 48;

interface PrefTarget {
  lab: Lab;
  samples: { t: number; w: number }[];
}

function prefTargets(prefs: Preference[]): PrefTarget[] {
  return prefs.map((p) => {
    const half = Math.max(p.extent, 0.02) / 2;
    const n = Math.max(3, Math.round((half * 2) * 24));
    const samples = [];
    for (let i = 0; i < n; i++) {
      const t = p.position - half + (2 * half * i) / (n - 1);
      if (t < 0 || t > 1) continue;
      // centre of the block counts more than its edges
      samples.push({ t, w: 1 - 0.5 * Math.abs(t - p.position) / half });
    }
    if (samples.length === 0) samples.push({ t: Math.min(1, Math.max(0, p.position)), w: 1 });
    return { lab: hexToLab(p.color), samples };
  });
}

export interface EnergyContext {
  settings: Settings;
  targets: PrefTarget[];
  preserve?: Lab[];
  preserveWeight: number;
}

export interface EnergyTerms {
  preference: number;
  smoothness: number;
  uniformity: number;
  discrimination: number;
  lightness: number;
  chroma: number;
  gamut: number;
  preservation: number;
  total: number;
}

/** Objective minimised by the annealer. Lower is better. */
export function energy(labs: Lab[], ctx: EnergyContext): EnergyTerms {
  const s = ctx.settings;
  const samples: Lab[] = [];
  for (let i = 0; i < N_SAMPLES; i++) samples.push(sampleLabs(labs, i / (N_SAMPLES - 1)));

  // preference match: weighted mean ΔE2000 inside each block
  let preference = 0;
  for (const tg of ctx.targets) {
    let sum = 0, wsum = 0;
    for (const { t, w } of tg.samples) {
      sum += w * deltaE2000(sampleLabs(labs, t), tg.lab);
      wsum += w;
    }
    preference += sum / wsum;
  }
  if (ctx.targets.length) preference /= Math.sqrt(ctx.targets.length);

  // smoothness: mean |second difference| of control points
  let curv = 0;
  for (let i = 1; i < labs.length - 1; i++) {
    curv += Math.hypot(
      labs[i - 1][0] - 2 * labs[i][0] + labs[i + 1][0],
      labs[i - 1][1] - 2 * labs[i][1] + labs[i + 1][1],
      labs[i - 1][2] - 2 * labs[i][2] + labs[i + 1][2],
    );
  }
  curv /= Math.max(1, labs.length - 2);
  const smoothness = curv * 1.2 * s.smoothness;

  // uniformity: coefficient of variation of local ΔE2000 speed; discrimination: total length
  const speeds: number[] = [];
  for (let i = 1; i < N_SAMPLES; i++) speeds.push(deltaE2000(samples[i - 1], samples[i]));
  const length = speeds.reduce((a, b) => a + b, 0);
  const mean = length / speeds.length;
  const sd = Math.sqrt(speeds.reduce((a, v) => a + (v - mean) ** 2, 0) / speeds.length);
  const uniformity = (sd / Math.max(mean, 1e-6)) * 40 * s.uniformity;
  const discrimination = -0.12 * Math.min(length, 160);

  // lightness profile
  let lightness = 0;
  const range = s.lMax - s.lMin;
  const Ls = samples.map((x) => x[0]);
  for (const L of Ls) lightness += 3 * (Math.max(0, s.lMin - L) + Math.max(0, L - s.lMax));
  const dir = (i: number): number => {
    switch (s.lightnessProfile) {
      case 'increasing': return 1;
      case 'decreasing': return -1;
      case 'diverging': return i / (N_SAMPLES - 1) < 0.5 ? 1 : -1;
      default: return 0;
    }
  };
  if (s.lightnessProfile !== 'free') {
    for (let i = 1; i < N_SAMPLES; i++) {
      const d = (Ls[i] - Ls[i - 1]) * dir(i);
      if (d < 0) lightness += -d * 6;
    }
    let span: number;
    if (s.lightnessProfile === 'diverging') {
      const mid = Ls[Math.floor(N_SAMPLES / 2)];
      span = Math.min(mid - Ls[0], mid - Ls[N_SAMPLES - 1]) * 2;
      lightness += Math.max(0, s.lMax - 8 - mid) * 1.5;
    } else span = Math.abs(Ls[N_SAMPLES - 1] - Ls[0]);
    lightness += Math.max(0, 0.75 * range - span) * 1.2;
  }

  // chroma ceiling and gamut
  let chroma = 0, gamut = 0;
  for (const x of samples) {
    chroma += Math.max(0, Math.hypot(x[1], x[2]) - s.maxChroma);
    gamut += gamutExcess(x);
  }
  chroma = (chroma / N_SAMPLES) * 2;
  gamut = (gamut / N_SAMPLES) * 300;

  // preservation of a previous design
  let preservation = 0;
  if (ctx.preserve && ctx.preserveWeight > 0) {
    for (let i = 0; i < labs.length; i++) preservation += deltaE76(labs[i], ctx.preserve[i]);
    preservation = (preservation / labs.length) * ctx.preserveWeight;
  }

  const total = preference + smoothness + uniformity + discrimination + lightness + chroma + gamut + preservation;
  return { preference, smoothness, uniformity, discrimination, lightness, chroma, gamut, preservation, total };
}

export interface AnnealOptions {
  init: Lab[];
  ctx: EnergyContext;
  iterations: number;
  startTemp: number;
  seed: number;
  onProgress?: (fraction: number) => void;
}

export function anneal(opts: AnnealOptions): { labs: Lab[]; energy: EnergyTerms } {
  const rand = mulberry32(opts.seed);
  let cur = opts.init.map((l) => [...l] as Lab);
  let curE = energy(cur, opts.ctx).total;
  let best = cur, bestE = curE;
  const n = opts.iterations;
  for (let k = 0; k < n; k++) {
    const T = opts.startTemp * Math.pow(0.002, k / n);
    const cand = cur.map((l) => [...l] as Lab);
    const sigma = 0.8 + 18 * T;
    // perturb one control point, occasionally a neighbour too
    const i = Math.floor(rand() * cand.length);
    const moves = rand() < 0.2 ? [i, Math.min(cand.length - 1, i + 1)] : [i];
    for (const j of moves) {
      cand[j][0] = Math.min(100, Math.max(0, cand[j][0] + gaussian(rand) * sigma));
      cand[j][1] += gaussian(rand) * sigma;
      cand[j][2] += gaussian(rand) * sigma;
    }
    const e = energy(cand, opts.ctx).total;
    if (e < curE || rand() < Math.exp(-(e - curE) / (T * 6 + 1e-9))) {
      cur = cand;
      curE = e;
      if (e < bestE) {
        best = cand;
        bestE = e;
      }
    }
    if (opts.onProgress && k % 250 === 0) opts.onProgress(k / n);
  }
  return { labs: best, energy: energy(best, opts.ctx) };
}

function profileL(settings: Settings, t: number): number {
  const { lMin, lMax } = settings;
  switch (settings.lightnessProfile) {
    case 'decreasing': return lMax - t * (lMax - lMin);
    case 'diverging': return lMin + (1 - Math.abs(2 * t - 1)) * (lMax - lMin);
    default: return lMin + t * (lMax - lMin);
  }
}

/** Initial curve guided by the preference shelf: nearest preference hue/chroma, profile lightness. */
export function initFromPreferences(settings: Settings, prefs: Preference[]): Lab[] {
  const ts = evenT(settings.controlPoints);
  return ts.map((t) => {
    let a = 0, b = 0, wsum = 0, L = 0;
    for (const p of prefs) {
      const lab = hexToLab(p.color);
      const d = Math.max(0, Math.abs(t - p.position) - p.extent / 2);
      const w = 1 / (0.02 + d * d * 50);
      a += w * lab[1];
      b += w * lab[2];
      L += w * lab[0];
      wsum += w;
    }
    const base = profileL(settings, t);
    if (wsum === 0) return [base, 0, 0] as Lab;
    return clipToGamut([0.5 * base + 0.5 * (L / wsum), a / wsum, b / wsum]);
  });
}

/** Random initial curve for ideation: a hue arc with random start, rotation and chroma. */
export function randomInit(settings: Settings, rand: () => number): Lab[] {
  const ts = evenT(settings.controlPoints);
  const h0 = rand() * 360;
  const dh = (rand() * 2 - 1) * 200;
  const c0 = 15 + rand() * 50, c1 = 15 + rand() * 50;
  return ts.map((t) => {
    const L = profileL(settings, t);
    const C = Math.min(settings.maxChroma, c0 + (c1 - c0) * t) * (0.6 + 0.4 * Math.sin(Math.PI * t));
    return clipToGamut(lchToLab([L, C, h0 + dh * t]));
  });
}

function resampleTo(labs: Lab[], k: number): Lab[] {
  if (labs.length === k) return labs;
  return evenT(k).map((t) => sampleLabs(labs, t));
}

export interface GenerateArgs {
  settings: Settings;
  preferences: Preference[];
  seed: number;
  onProgress?: (f: number) => void;
}

/** P1 [tool generate]: preferences + settings → pref_curve */
export function generateFromPreferences({ settings, preferences, seed, onProgress }: GenerateArgs): Curve {
  const { labs } = anneal({
    init: preferences.length ? initFromPreferences(settings, preferences) : randomInit(settings, mulberry32(seed)),
    ctx: { settings, targets: prefTargets(preferences), preserveWeight: 0 },
    iterations: settings.iterations,
    startTemp: 1,
    seed,
    onProgress,
  });
  return curveFromLabs(labs.map(clipToGamut));
}

export interface ReoptimizeArgs extends GenerateArgs {
  previous: Curve;
  /** how strongly to keep the previous structure (P5 uses a higher value) */
  preserveWeight: number;
  /** optional edited control points to start from (P5) */
  start?: Curve;
}

/** P2/P4/P5 [tool modify]: re-optimise the previous colormap with updated preferences. */
export function reoptimize({ settings, preferences, seed, previous, preserveWeight, start, onProgress }: ReoptimizeArgs): Curve {
  const prev = resampleTo(curveLabs(previous), settings.controlPoints);
  const init = start ? resampleTo(curveLabs(start), settings.controlPoints) : prev;
  const { labs } = anneal({
    init,
    ctx: { settings, targets: prefTargets(preferences), preserve: prev, preserveWeight },
    iterations: Math.round(settings.iterations * 0.7),
    startTemp: 0.25,
    seed,
    onProgress,
  });
  return curveFromLabs(labs.map(clipToGamut));
}

/** P3 [tool generate]: several colormaps from random starts, without preferences. */
export function ideate({ settings, seed, onProgress }: Omit<GenerateArgs, 'preferences'>): Curve[] {
  const out: Curve[] = [];
  const n = settings.suggestions;
  for (let i = 0; i < n; i++) {
    const rand = mulberry32(seed + i * 7919);
    const { labs } = anneal({
      init: randomInit(settings, rand),
      ctx: { settings, targets: [], preserveWeight: 0 },
      iterations: Math.round(settings.iterations * 0.6),
      startTemp: 0.6,
      seed: seed + i * 104729,
      onProgress: onProgress ? (f) => onProgress((i + f) / n) : undefined,
    });
    out.push(curveFromLabs(labs.map(clipToGamut)));
  }
  return out;
}

export { labToLch };
