// modified_vae: the heightfield decoder whose parameters (vae_weights) are fine-tuned in
// process 1 and used by [model generate]~ in processes 2 and 3.
//
// Without a diffusion VAE available, the decoder is an explicit, inspectable function:
// a weighted sum of standardised image feature maps, followed by robust normalisation,
// contrast, gamma and smoothing. Its numeric parameters are `VaeWeights`.

import {
  ImageGray,
  boxBlur,
  gradientMagnitude,
  localStd,
  makeGray,
  normalizeRobust,
  pearson,
  resizeGray,
  stats,
} from './image';

export const DECODER_RES = 128;

export const FEATURE_NAMES = [
  'luminance',
  'blur_fine',
  'blur_coarse',
  'detail_highpass',
  'edge_magnitude',
  'local_contrast',
  'bias',
] as const;
export const N_FEATURES = FEATURE_NAMES.length;

/** (modified_vae: artifact formal) — the decoder architecture, shown in the Train view. */
export const MODIFIED_VAE = {
  name: 'heightfield-decoder-v1',
  resolution: DECODER_RES,
  features: FEATURE_NAMES,
  formula:
    'h = normalize(Σ_i w_i·g_i·z(f_i(L)))  ;  h = invert ? 1−h : h  ;  h = clamp(0.5 + (h−0.5)·contrast)  ;  h = h^(gamma_w·gamma_g)  ;  h = blur(h, smoothing)',
  notes:
    'L = texture luminance at 128×128. z() standardises each feature map per image. w = vae_weights (trained), g / invert / contrast / gamma_g / smoothing = per-image generation adjustments.',
};

/** (vae_weights: artifact numeric) */
export interface VaeWeights {
  weights: number[]; // length N_FEATURES
  gamma: number;
  smoothing: number; // blur radius in pixels at DECODER_RES
  loss?: number; // MSE on training pairs
  trainedOn?: number;
  source: 'default' | 'trained';
  rationale?: string;
  updatedAt?: string;
}

/** Per-image output of [model generate]~, decoded into the heightfield. */
export interface GenerateAdjust {
  invert: boolean;
  gains: number[]; // length N_FEATURES, multipliers on the trained weights
  contrast: number;
  gamma: number;
  smoothing: number;
  rationale: string;
}

export const DEFAULT_WEIGHTS: VaeWeights = {
  weights: [0.8, 0.4, 0.2, 0.5, -0.2, 0.0, 0.0],
  gamma: 1,
  smoothing: 1,
  source: 'default',
  rationale: 'Untrained default: brighter regions are raised, fine detail adds relief.',
};

export const NEUTRAL_ADJUST: GenerateAdjust = {
  invert: false,
  gains: new Array(N_FEATURES).fill(1),
  contrast: 1,
  gamma: 1,
  smoothing: 1,
  rationale: 'neutral',
};

const clampNum = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : dflt;
  return Math.min(hi, Math.max(lo, n));
};

/** Validate and clamp a model-produced weight object. Throws if structurally unusable. */
export function validateWeights(raw: any): VaeWeights {
  if (!raw || !Array.isArray(raw.weights) || raw.weights.length !== N_FEATURES) {
    throw new Error(`vae_weights must contain "weights" with ${N_FEATURES} numbers`);
  }
  const weights = raw.weights.map((w: unknown) => clampNum(w, -3, 3, 0));
  if (weights.slice(0, N_FEATURES - 1).every((w: number) => Math.abs(w) < 1e-6)) {
    throw new Error('vae_weights are all zero');
  }
  return {
    weights,
    gamma: clampNum(raw.gamma, 0.3, 3, 1),
    smoothing: Math.round(clampNum(raw.smoothing, 0, 6, 1)),
    source: 'trained',
    rationale: typeof raw.rationale === 'string' ? raw.rationale.slice(0, 2000) : undefined,
  };
}

export function validateAdjust(raw: any): GenerateAdjust {
  if (!raw || typeof raw !== 'object') throw new Error('generation output must be an object');
  const gains = Array.isArray(raw.gains) && raw.gains.length === N_FEATURES
    ? raw.gains.map((g: unknown) => clampNum(g, 0, 3, 1))
    : new Array(N_FEATURES).fill(1);
  return {
    invert: raw.invert === true,
    gains,
    contrast: clampNum(raw.contrast, 0.3, 3, 1),
    gamma: clampNum(raw.gamma, 0.3, 3, 1),
    smoothing: Math.round(clampNum(raw.smoothing, 0, 6, 1)),
    rationale: typeof raw.rationale === 'string' ? raw.rationale.slice(0, 2000) : '',
  };
}

function standardize(data: Float32Array): Float32Array {
  const s = stats(data);
  const sd = s.std || 1;
  return data.map((v) => (v - s.mean) / sd);
}

/** Feature maps f_i(L) at DECODER_RES, each standardised (bias = 1). */
export function featureMaps(gray: ImageGray): Float32Array[] {
  const L = gray.w === DECODER_RES && gray.h === DECODER_RES ? gray : resizeGray(gray, DECODER_RES, DECODER_RES);
  const fine = boxBlur(L, 1);
  const coarse = boxBlur(L, 6);
  const detail = L.data.map((v, i) => v - coarse.data[i]);
  const edges = gradientMagnitude(fine);
  const contrast = localStd(L, 3);
  const maps = [L.data, fine.data, coarse.data, detail, edges.data, contrast.data].map(standardize);
  maps.push(new Float32Array(L.data.length).fill(1));
  return maps;
}

/** Decode a heightfield from a texture's luminance. */
export function decodeHeightfield(gray: ImageGray, w: VaeWeights, adj: GenerateAdjust = NEUTRAL_ADJUST): ImageGray {
  const maps = featureMaps(gray);
  const n = DECODER_RES * DECODER_RES;
  const acc = new Float32Array(n);
  for (let f = 0; f < N_FEATURES; f++) {
    const k = w.weights[f] * adj.gains[f];
    if (k === 0) continue;
    const m = maps[f];
    for (let i = 0; i < n; i++) acc[i] += k * m[i];
  }
  let h = normalizeRobust(acc);
  const gamma = w.gamma * adj.gamma;
  for (let i = 0; i < n; i++) {
    let v = adj.invert ? 1 - h[i] : h[i];
    v = Math.min(1, Math.max(0, 0.5 + (v - 0.5) * adj.contrast));
    h[i] = Math.pow(v, gamma);
  }
  const out = boxBlur({ w: DECODER_RES, h: DECODER_RES, data: h }, adj.smoothing ?? w.smoothing);
  return out;
}

export function prepRef(ref: ImageGray): Float32Array {
  const r = ref.w === DECODER_RES && ref.h === DECODER_RES ? ref : resizeGray(ref, DECODER_RES, DECODER_RES);
  return normalizeRobust(r.data, 0, 1);
}

/** Mean squared error between decoded and reference heightfields. */
export function heightLoss(pred: ImageGray, ref: ImageGray): number {
  const r = prepRef(ref);
  let s = 0;
  for (let i = 0; i < r.length; i++) s += (pred.data[i] - r[i]) ** 2;
  return s / r.length;
}

export function trainingLoss(pairs: { texture: ImageGray; height: ImageGray }[], w: VaeWeights): number {
  if (!pairs.length) return NaN;
  let s = 0;
  for (const p of pairs) s += heightLoss(decodeHeightfield(p.texture, w, { ...NEUTRAL_ADJUST, smoothing: w.smoothing }), p.height);
  return s / pairs.length;
}

/** Per-feature statistics sent to the model during [model train]. */
export interface TrainingStats {
  pairs: number;
  correlations: number[][]; // [pair][feature] Pearson r with reference height
  meanCorrelation: number[];
  probeWeights: number[]; // least-squares linear probe across all pairs
}

export function trainingStats(pairs: { texture: ImageGray; height: ImageGray }[]): TrainingStats {
  const correlations: number[][] = [];
  const ata = Array.from({ length: N_FEATURES }, () => new Array(N_FEATURES).fill(0));
  const atb = new Array(N_FEATURES).fill(0);
  for (const p of pairs) {
    const maps = featureMaps(p.texture);
    const ref = prepRef(p.height);
    correlations.push(maps.slice(0, N_FEATURES - 1).map((m) => pearson(m, ref)).concat([0]));
    for (let i = 0; i < ref.length; i += 3) {
      for (let a = 0; a < N_FEATURES; a++) {
        atb[a] += maps[a][i] * ref[i];
        for (let b = 0; b < N_FEATURES; b++) ata[a][b] += maps[a][i] * maps[b][i];
      }
    }
  }
  for (let a = 0; a < N_FEATURES; a++) ata[a][a] += 1e-3 * (ata[a][a] || 1);
  const probeWeights = solve(ata, atb);
  const meanCorrelation = FEATURE_NAMES.map((_, f) =>
    correlations.length ? correlations.reduce((s, c) => s + c[f], 0) / correlations.length : 0,
  );
  return { pairs: pairs.length, correlations, meanCorrelation, probeWeights };
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-9;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-9));
}

export { makeGray };
