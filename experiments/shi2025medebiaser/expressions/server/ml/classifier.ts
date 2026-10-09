// (classifier: artifact numeric) — a small class-activation-map (CAM) network over image patches.
//
// image 64×64 → avg-pool to 32×32 → 7×7 grid of 8×8 patches (stride 4), each a 192-vector
// patch p:  h_p = relu(W1 x_p + b1)            (skipped for linear-cam: h_p = x_p)
// evidence: s_cp = W2_c · h_p                   (this grid is the heatmap for label c)
// logit_c = mean_p s_cp + b2_c,  probability = sigmoid(logit_c)
import { GRID, IMAGE_SIZE, MODEL_DESCRIPTIONS, type ModelChoice } from '../../shared/types.ts';

export const POOLED = 32;
export const PATCH = 8;
export const STRIDE = 4;
export const P = GRID * GRID; // 49 patches
export const D = PATCH * PATCH * 3; // 192

export interface ClassifierWeights {
  arch: ModelChoice;
  hidden: number;
  labels: number;
  W1: Float32Array; // hidden × D
  b1: Float32Array; // hidden
  W2: Float32Array; // labels × K
  b2: Float32Array; // labels
}

export function inputDim(w: ClassifierWeights) {
  return w.hidden > 0 ? w.hidden : D;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export function initClassifier(arch: ModelChoice, labels: number, seed: number): ClassifierWeights {
  const rand = mulberry32(seed * 7919 + 1);
  const hidden = MODEL_DESCRIPTIONS[arch].hidden;
  const K = hidden > 0 ? hidden : D;
  const W1 = new Float32Array(hidden * D);
  for (let i = 0; i < W1.length; i++) W1[i] = gaussian(rand) * Math.sqrt(2 / D);
  const b1 = new Float32Array(hidden);
  const W2 = new Float32Array(labels * K);
  for (let i = 0; i < W2.length; i++) W2[i] = gaussian(rand) * Math.sqrt(1 / K);
  const b2 = new Float32Array(labels);
  return { arch, hidden, labels, W1, b1, W2, b2 };
}

export function cloneWeights(w: ClassifierWeights): ClassifierWeights {
  return { ...w, W1: w.W1.slice(), b1: w.b1.slice(), W2: w.W2.slice(), b2: w.b2.slice() };
}

export function serializeWeights(w: ClassifierWeights) {
  return { arch: w.arch, hidden: w.hidden, labels: w.labels, W1: Array.from(w.W1), b1: Array.from(w.b1), W2: Array.from(w.W2), b2: Array.from(w.b2) };
}

export function deserializeWeights(o: ReturnType<typeof serializeWeights>): ClassifierWeights {
  return { arch: o.arch, hidden: o.hidden, labels: o.labels, W1: Float32Array.from(o.W1), b1: Float32Array.from(o.b1), W2: Float32Array.from(o.W2), b2: Float32Array.from(o.b2) };
}

/** Turn a 64×64 RGB image (HWC floats in [0,1]) into the P×D patch matrix the classifier reads. */
export function imageToPatches(rgb: Float32Array): Float32Array {
  const pooled = new Float32Array(POOLED * POOLED * 3);
  const f = IMAGE_SIZE / POOLED;
  for (let y = 0; y < POOLED; y++)
    for (let x = 0; x < POOLED; x++)
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) s += rgb[((y * f + dy) * IMAGE_SIZE + (x * f + dx)) * 3 + c];
        pooled[(y * POOLED + x) * 3 + c] = s / (f * f);
      }
  // normalise away the per-image background tint: subtract the mean colour of the image
  const mean = [0, 0, 0];
  for (let i = 0; i < POOLED * POOLED; i++) for (let c = 0; c < 3; c++) mean[c] += pooled[i * 3 + c] / (POOLED * POOLED);
  const out = new Float32Array(P * D);
  for (let gy = 0; gy < GRID; gy++)
    for (let gx = 0; gx < GRID; gx++) {
      const base = (gy * GRID + gx) * D;
      let k = 0;
      for (let y = 0; y < PATCH; y++)
        for (let x = 0; x < PATCH; x++)
          for (let c = 0; c < 3; c++) out[base + k++] = (pooled[((gy * STRIDE + y) * POOLED + gx * STRIDE + x) * 3 + c] - mean[c]) * 2;
    }
  return out;
}

export interface ForwardResult {
  hiddenActs: Float32Array | null; // P × hidden
  evidence: Float32Array; // labels × P
  logits: Float32Array;
  probs: Float32Array;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function forward(w: ClassifierWeights, patches: Float32Array): ForwardResult {
  const K = inputDim(w);
  let feats: Float32Array = patches;
  let hiddenActs: Float32Array | null = null;
  if (w.hidden > 0) {
    hiddenActs = new Float32Array(P * w.hidden);
    for (let p = 0; p < P; p++) {
      const xo = p * D;
      for (let h = 0; h < w.hidden; h++) {
        let s = w.b1[h];
        const wo = h * D;
        for (let d = 0; d < D; d++) s += w.W1[wo + d] * patches[xo + d];
        hiddenActs[p * w.hidden + h] = s > 0 ? s : 0;
      }
    }
    feats = hiddenActs;
  }
  const evidence = new Float32Array(w.labels * P);
  const logits = new Float32Array(w.labels);
  const probs = new Float32Array(w.labels);
  for (let c = 0; c < w.labels; c++) {
    let sum = 0;
    for (let p = 0; p < P; p++) {
      let s = 0;
      const fo = p * K;
      const wo = c * K;
      for (let k = 0; k < K; k++) s += w.W2[wo + k] * feats[fo + k];
      evidence[c * P + p] = s;
      sum += s;
    }
    logits[c] = sum / P + w.b2[c];
    probs[c] = sigmoid(logits[c]);
  }
  return { hiddenActs, evidence, logits, probs };
}

/** Attention constraint for one image: evidence for `label` outside the mask should be zero (either sign). */
export interface AttentionTarget {
  label: number;
  coverage: number[]; // P values in [0,1], fraction of each patch inside the mask
}

export interface Grads {
  W1: Float32Array;
  b1: Float32Array;
  W2: Float32Array;
  b2: Float32Array;
}

export function zeroGrads(w: ClassifierWeights): Grads {
  return { W1: new Float32Array(w.W1.length), b1: new Float32Array(w.b1.length), W2: new Float32Array(w.W2.length), b2: new Float32Array(w.b2.length) };
}

/** Accumulate gradients for one example; returns [bce, attentionLoss]. */
export function backward(
  w: ClassifierWeights,
  patches: Float32Array,
  y: number[],
  targets: AttentionTarget[],
  attentionWeight: number,
  g: Grads,
): [number, number] {
  const f = forward(w, patches);
  const K = inputDim(w);
  const C = w.labels;
  const gEv = new Float32Array(C * P);
  let bce = 0;
  for (let c = 0; c < C; c++) {
    const p = Math.min(Math.max(f.probs[c], 1e-7), 1 - 1e-7);
    bce += -(y[c] * Math.log(p) + (1 - y[c]) * Math.log(1 - p)) / C;
    const gl = (f.probs[c] - y[c]) / C;
    g.b2[c] += gl;
    for (let q = 0; q < P; q++) gEv[c * P + q] = gl / P;
  }
  let att = 0;
  for (const t of targets) {
    let norm = 0;
    for (let q = 0; q < P; q++) norm += 1 - t.coverage[q];
    if (norm < 1e-6) continue;
    for (let q = 0; q < P; q++) {
      const s = f.evidence[t.label * P + q];
      const o = 1 - t.coverage[q];
      att += (attentionWeight * o * s * s) / norm;
      gEv[t.label * P + q] += (attentionWeight * 2 * o * s) / norm;
    }
  }
  const feats = f.hiddenActs ?? patches;
  const gFeat = w.hidden > 0 ? new Float32Array(P * K) : null;
  for (let c = 0; c < C; c++)
    for (let q = 0; q < P; q++) {
      const ge = gEv[c * P + q];
      if (ge === 0) continue;
      const fo = q * K;
      const wo = c * K;
      for (let k = 0; k < K; k++) {
        g.W2[wo + k] += ge * feats[fo + k];
        if (gFeat) gFeat[fo + k] += ge * w.W2[wo + k];
      }
    }
  if (gFeat && f.hiddenActs) {
    for (let q = 0; q < P; q++)
      for (let h = 0; h < w.hidden; h++) {
        if (f.hiddenActs[q * w.hidden + h] <= 0) continue;
        const gh = gFeat[q * K + h];
        if (gh === 0) continue;
        g.b1[h] += gh;
        const wo = h * D;
        const xo = q * D;
        for (let d = 0; d < D; d++) g.W1[wo + d] += gh * patches[xo + d];
      }
  }
  return [bce, att];
}

export function bceLoss(w: ClassifierWeights, patches: Float32Array, y: number[]): number {
  const f = forward(w, patches);
  let l = 0;
  for (let c = 0; c < w.labels; c++) {
    const p = Math.min(Math.max(f.probs[c], 1e-7), 1 - 1e-7);
    l += -(y[c] * Math.log(p) + (1 - y[c]) * Math.log(1 - p));
  }
  return l / w.labels;
}

export class Adam {
  private m: Float32Array[];
  private v: Float32Array[];
  private t = 0;
  constructor(private params: Float32Array[], private lr: number, private b1 = 0.9, private b2 = 0.999, private eps = 1e-8) {
    this.m = params.map((p) => new Float32Array(p.length));
    this.v = params.map((p) => new Float32Array(p.length));
  }
  step(grads: Float32Array[], scale: number) {
    this.t++;
    const c1 = 1 - Math.pow(this.b1, this.t);
    const c2 = 1 - Math.pow(this.b2, this.t);
    this.params.forEach((p, i) => {
      const g = grads[i];
      const m = this.m[i];
      const v = this.v[i];
      for (let j = 0; j < p.length; j++) {
        const gj = g[j] * scale;
        m[j] = this.b1 * m[j] + (1 - this.b1) * gj;
        v[j] = this.b2 * v[j] + (1 - this.b2) * gj * gj;
        p[j] -= (this.lr * (m[j] / c1)) / (Math.sqrt(v[j] / c2) + this.eps);
      }
    });
  }
}
