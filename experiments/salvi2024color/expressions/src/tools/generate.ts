// Process 3: tool generate — candidate curves from settings alone.
// Seeded random search over a small parametric family, hill-climbing on a score that
// rewards discriminative power, uniform ΔE steps, in-gamut colours and (optionally)
// CVD robustness. Control points are then re-spaced for equal ΔE arc length.
import { deltaE2000, gamutMap, inGamut, lchToLab, type Lab } from '../color/convert';
import { curveToColormap } from '../color/colormap';
import { newId, sampleCurve } from '../color/curve';
import { coreMetrics } from './evaluate';
import { rng } from './random';
import type { ControlPoint, Curve, Settings } from '../types';

interface Params {
  h0: number; // start hue (deg)
  dh: number; // hue rotation (sequential) or hue offset of second arm from 180° (diverging)
  c0: number; // chroma at start
  cp: number; // peak chroma
  tp: number; // peak position
  c1: number; // chroma at end
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function chromaAt(p: Params, t: number) {
  return t <= p.tp ? lerp(p.c0, p.cp, t / p.tp) : lerp(p.cp, p.c1, (t - p.tp) / (1 - p.tp));
}

export function buildCurve(settings: Settings, p: Params): Curve {
  const n = Math.max(3, settings.numControlPoints);
  const pts: ControlPoint[] = [];
  const darkToLight = settings.direction === 'dark-to-light';
  if (settings.kind === 'sequential') {
    const [Ls, Le] = darkToLight
      ? [settings.lightnessMin, settings.lightnessMax]
      : [settings.lightnessMax, settings.lightnessMin];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const lab = gamutMap(lchToLab([lerp(Ls, Le, t), chromaAt(p, t), p.h0 + p.dh * t]));
      pts.push({ t, L: lab[0], a: lab[1], b: lab[2] });
    }
  } else {
    const half = Math.max(2, Math.floor(n / 2));
    // ends → centre: ends at one lightness extreme, centre at the other
    const [Lend, Lcen] = darkToLight
      ? [settings.lightnessMin + 10, settings.lightnessMax]
      : [settings.lightnessMax - 10, settings.lightnessMin + 15];
    const h2 = p.h0 + 180 + p.dh;
    for (let i = 0; i <= half; i++) {
      const s = i / half; // 0 at end, 1 at centre
      const C = lerp(p.cp, 4, s * s);
      const L = lerp(Lend, Lcen, s);
      const left = gamutMap(lchToLab([L, C, p.h0]));
      const right = gamutMap(lchToLab([L, C, h2]));
      const tl = 0.5 * s;
      pts.push({ t: tl, L: left[0], a: left[1], b: left[2] });
      if (i < half) pts.push({ t: 1 - tl, L: right[0], a: right[1], b: right[2] });
    }
  }
  return { id: newId('candidate'), points: pts.sort((a, b) => a.t - b.t) };
}

/** Re-space control points so each segment covers an equal share of ΔE2000 arc length. */
export function equalizeArcLength(curve: Curve, n: number): Curve {
  const dense = sampleCurve(curve, 256);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + deltaE2000(dense[i - 1], dense[i]));
  const total = cum[cum.length - 1];
  if (total === 0) return curve;
  const pts: ControlPoint[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (k / (n - 1)) * total;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const span = cum[j + 1] - cum[j];
    const f = span === 0 ? 0 : (target - cum[j]) / span;
    const lab = gamutMap(dense[j].map((v, c) => lerp(v, dense[j + 1][c], f)) as Lab);
    pts.push({ t: k / (n - 1), L: lab[0], a: lab[1], b: lab[2] });
  }
  return { id: curve.id, points: pts };
}

export function scoreCurve(settings: Settings, curve: Curve): number {
  const cm = curveToColormap(curve, 96);
  const m = coreMetrics(settings, cm.colors);
  const clip = sampleCurve(curve, 48).filter((l) => !inGamut(l)).length / 48;
  return (
    m.discriminativePower / 60 +
    2 * m.uniformity +
    2 * m.lightnessMonotonicity -
    3 * clip +
    (settings.cvdSafe ? 3 * m.cvdMinRetention : 0)
  );
}

function randomParams(r: () => number): Params {
  const tp = 0.2 + 0.6 * r();
  return {
    h0: r() * 360,
    dh: (r() * 2 - 1) * 140,
    c0: 10 + r() * 40,
    cp: 30 + r() * 60,
    tp,
    c1: 5 + r() * 40,
  };
}

function perturb(p: Params, r: () => number, scale: number): Params {
  const j = (v: number, s: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v + (r() * 2 - 1) * s * scale));
  return {
    h0: (p.h0 + (r() * 2 - 1) * 25 * scale + 360) % 360,
    dh: j(p.dh, 30, -160, 160),
    c0: j(p.c0, 10, 0, 100),
    cp: j(p.cp, 12, 10, 110),
    tp: j(p.tp, 0.1, 0.1, 0.9),
    c1: j(p.c1, 10, 0, 100),
  };
}

const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

export function generateCandidates(settings: Settings): Curve[] {
  const r = rng(settings.seed);
  const k = Math.max(1, settings.numCandidates);
  // 1. random exploration
  const pool = Array.from({ length: 160 }, () => {
    const p = randomParams(r);
    return { p, score: scoreCurve(settings, buildCurve(settings, p)) };
  }).sort((a, b) => b.score - a.score);
  // 2. pick a hue-diverse set of seeds
  const minSep = 300 / (k * 2);
  const seeds: Params[] = [];
  for (const c of pool) {
    if (seeds.length >= k) break;
    if (seeds.every((s) => hueDistance(s.h0, c.p.h0) >= minSep)) seeds.push(c.p);
  }
  for (const c of pool) if (seeds.length < k && !seeds.includes(c.p)) seeds.push(c.p);
  // 3. hill-climb each seed, keeping hue close to keep diversity
  return seeds.map((seed) => {
    let best = seed;
    let bestScore = scoreCurve(settings, buildCurve(settings, best));
    for (let it = 0; it < 40; it++) {
      const cand = perturb(best, r, 1 - it / 50);
      if (hueDistance(cand.h0, seed.h0) > minSep / 2) continue;
      const s = scoreCurve(settings, buildCurve(settings, cand));
      if (s > bestScore) {
        best = cand;
        bestScore = s;
      }
    }
    const curve = buildCurve(settings, best);
    if (settings.kind === 'sequential') return equalizeArcLength(curve, settings.numControlPoints);
    return curve;
  });
}
