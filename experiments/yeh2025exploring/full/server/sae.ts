// model_3: gated sparse autoencoder (Rajamanoharan et al. style), trained in-process.
//   x_c = s·(x - μ) - b_dec
//   π_gate = W_gate x_c + b_gate               f_gate = 1[π_gate > 0]
//   f_mag  = ReLU(exp(r_mag) ⊙ W_gate x_c + b_mag)
//   f      = f_gate ⊙ f_mag                   x̂ = D f + b_dec
//   L = ||x̂ - x||² + λ Σ ReLU(π_gate) + ||D_frozen ReLU(π_gate) + b_dec - x||²
// Decoder rows are kept at unit norm; they are the learned concept directions.

export interface SAEModel {
  dim: number;
  latents: number;
  mean: number[];
  scale: number;
  Wg: Float64Array; // latents × dim
  bg: Float64Array;
  rmag: Float64Array;
  bmag: Float64Array;
  D: Float64Array; // latents × dim (decoder rows)
  bdec: Float64Array;
}

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
}

class Adam {
  m: Float64Array; v: Float64Array; t = 0;
  constructor(public p: Float64Array, public lr: number) { this.m = new Float64Array(p.length); this.v = new Float64Array(p.length); }
  step(g: Float64Array) {
    this.t++;
    const b1 = 0.9, b2 = 0.999, c1 = 1 - b1 ** this.t, c2 = 1 - b2 ** this.t;
    for (let i = 0; i < g.length; i++) {
      this.m[i] = b1 * this.m[i] + (1 - b1) * g[i];
      this.v[i] = b2 * this.v[i] + (1 - b2) * g[i] * g[i];
      this.p[i] -= (this.lr * (this.m[i] / c1)) / (Math.sqrt(this.v[i] / c2) + 1e-8);
    }
  }
}

function prep(model: Pick<SAEModel, 'mean' | 'scale' | 'dim'>, x: number[]): Float64Array {
  const out = new Float64Array(model.dim);
  for (let i = 0; i < model.dim; i++) out[i] = (x[i] - model.mean[i]) * model.scale;
  return out;
}

/** Encode one (unscaled) embedding into gated-SAE latent activations. */
export function encode(model: SAEModel, x: number[]): { f: Float64Array; gate: Float64Array } {
  const { dim, latents, Wg, bg, rmag, bmag, bdec } = model;
  const xs = prep(model, x);
  const f = new Float64Array(latents), gate = new Float64Array(latents);
  for (let j = 0; j < latents; j++) {
    let dot = 0;
    for (let i = 0; i < dim; i++) dot += Wg[j * dim + i] * (xs[i] - bdec[i]);
    const g = dot + bg[j];
    const m = Math.exp(rmag[j]) * dot + bmag[j];
    gate[j] = g;
    f[j] = g > 0 && m > 0 ? m : 0;
  }
  return { f, gate };
}

export function trainGatedSAE(
  X: number[][],
  opts: { latents?: number; epochs?: number; lambda?: number; lr?: number; batch?: number; onProgress?: (p: number, info: string) => void } = {},
): SAEModel {
  const n = X.length, dim = X[0].length;
  const latents = opts.latents ?? Math.max(16, Math.min(64, Math.floor(n / 6)));
  const epochs = opts.epochs ?? 60, lambda = opts.lambda ?? 5, batch = opts.batch ?? 32;
  const r = rng(3);
  const mean = Array.from({ length: dim }, (_, i) => X.reduce((s, x) => s + x[i], 0) / n);
  const avgNorm = X.reduce((s, x) => s + Math.hypot(...x.map((v, i) => v - mean[i])), 0) / n;
  const scale = Math.sqrt(dim) / (avgNorm || 1);
  const model: SAEModel = {
    dim, latents, mean, scale,
    Wg: new Float64Array(latents * dim), bg: new Float64Array(latents),
    rmag: new Float64Array(latents), bmag: new Float64Array(latents),
    D: new Float64Array(latents * dim), bdec: new Float64Array(dim),
  };
  // init decoder rows from random data points (unit norm); encoder = decoder transpose
  for (let j = 0; j < latents; j++) {
    const xs = prep(model, X[Math.floor(r() * n)]);
    for (let i = 0; i < dim; i++) xs[i] += (r() - 0.5) * 0.5;
    const nrm = Math.hypot(...xs) || 1;
    for (let i = 0; i < dim; i++) { model.D[j * dim + i] = xs[i] / nrm; model.Wg[j * dim + i] = (xs[i] / nrm) * 0.1; }
  }
  const lr = opts.lr ?? 2e-3;
  const opt = {
    Wg: new Adam(model.Wg, lr), bg: new Adam(model.bg, lr), rmag: new Adam(model.rmag, lr),
    bmag: new Adam(model.bmag, lr), D: new Adam(model.D, lr), bdec: new Adam(model.bdec, lr),
  };
  const data = X.map((x) => prep(model, x));
  const order = data.map((_, i) => i);
  for (let ep = 0; ep < epochs; ep++) {
    for (let i = order.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [order[i], order[k]] = [order[k], order[i]]; }
    let lossSum = 0, l0Sum = 0;
    for (let b0 = 0; b0 < n; b0 += batch) {
      const g = { Wg: new Float64Array(latents * dim), bg: new Float64Array(latents), rmag: new Float64Array(latents), bmag: new Float64Array(latents), D: new Float64Array(latents * dim), bdec: new Float64Array(dim) };
      const idx = order.slice(b0, b0 + batch);
      for (const s of idx) {
        const x = data[s];
        const xc = new Float64Array(dim);
        for (let i = 0; i < dim; i++) xc[i] = x[i] - model.bdec[i];
        const dot = new Float64Array(latents), gp = new Float64Array(latents), mp = new Float64Array(latents), f = new Float64Array(latents);
        for (let j = 0; j < latents; j++) {
          let d = 0;
          for (let i = 0; i < dim; i++) d += model.Wg[j * dim + i] * xc[i];
          dot[j] = d; gp[j] = d + model.bg[j]; mp[j] = Math.exp(model.rmag[j]) * d + model.bmag[j];
          f[j] = gp[j] > 0 && mp[j] > 0 ? mp[j] : 0;
          if (f[j] > 0) l0Sum++;
        }
        // reconstruction and auxiliary reconstruction
        const e = new Float64Array(dim), ea = new Float64Array(dim);
        for (let i = 0; i < dim; i++) { e[i] = model.bdec[i] - x[i]; ea[i] = model.bdec[i] - x[i]; }
        for (let j = 0; j < latents; j++) {
          const fj = f[j], aj = gp[j] > 0 ? gp[j] : 0;
          if (fj === 0 && aj === 0) continue;
          for (let i = 0; i < dim; i++) { const dj = model.D[j * dim + i]; e[i] += dj * fj; ea[i] += dj * aj; }
        }
        let le = 0;
        for (let i = 0; i < dim; i++) { le += e[i] * e[i] + ea[i] * ea[i]; e[i] *= 2; ea[i] *= 2; g.bdec[i] += e[i]; }
        lossSum += le;
        for (let j = 0; j < latents; j++) {
          let dfj = 0, dAux = 0;
          if (f[j] > 0) {
            for (let i = 0; i < dim; i++) { dfj += model.D[j * dim + i] * e[i]; g.D[j * dim + i] += e[i] * f[j]; }
          }
          let dg = 0;
          if (gp[j] > 0) {
            for (let i = 0; i < dim; i++) dAux += model.D[j * dim + i] * ea[i]; // decoder frozen for aux loss
            lossSum += lambda * gp[j];
            dg = lambda + dAux;
          }
          const em = Math.exp(model.rmag[j]);
          const dm = f[j] > 0 ? dfj : 0;
          g.bmag[j] += dm; g.rmag[j] += dm * em * dot[j]; g.bg[j] += dg;
          const dW = dm * em + dg;
          if (dW !== 0) for (let i = 0; i < dim; i++) g.Wg[j * dim + i] += dW * xc[i];
        }
      }
      const inv = 1 / idx.length;
      for (const k of Object.keys(g) as (keyof typeof g)[]) { const arr = g[k]; for (let i = 0; i < arr.length; i++) arr[i] *= inv; opt[k].step(arr); }
      // renormalize decoder rows
      for (let j = 0; j < latents; j++) {
        let nrm = 0;
        for (let i = 0; i < dim; i++) nrm += model.D[j * dim + i] ** 2;
        nrm = Math.sqrt(nrm) || 1;
        for (let i = 0; i < dim; i++) model.D[j * dim + i] /= nrm;
      }
    }
    opts.onProgress?.((ep + 1) / epochs, `epoch ${ep + 1}/${epochs} loss ${(lossSum / n).toFixed(2)} L0 ${(l0Sum / n).toFixed(1)}`);
  }
  return model;
}

export function conceptVector(model: SAEModel, j: number): number[] {
  return Array.from(model.D.subarray(j * model.dim, (j + 1) * model.dim));
}
