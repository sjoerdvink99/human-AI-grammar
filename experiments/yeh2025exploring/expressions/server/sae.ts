// model_3 train: a small sparse autoencoder over reference embeddings.
// Each decoder direction is one concept vector; encoder activations say how strongly a
// sentence expresses each concept (used by tool_4 match).
import { rng } from './vec.ts';

export interface SAE {
  d: number;
  k: number;
  We: Float64Array; // k x d
  be: Float64Array; // k
  Wd: Float64Array; // k x d (rows unit-norm)
  bd: Float64Array; // d
}

export interface TrainOptions { features?: number; epochs?: number; l1?: number; lr?: number; seed?: number }

export function trainSAE(X: number[][], opts: TrainOptions = {}): SAE {
  const n = X.length, d = X[0].length;
  const k = opts.features ?? 32;
  const epochs = opts.epochs ?? 150;
  const l1 = opts.l1 ?? 0.15;
  const lr = opts.lr ?? 0.003;
  const rand = rng(opts.seed ?? 11);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

  const bd = new Float64Array(d);
  for (const x of X) for (let j = 0; j < d; j++) bd[j] += x[j] / n;
  const Wd = new Float64Array(k * d);
  for (let i = 0; i < k * d; i++) Wd[i] = gauss();
  normRows(Wd, k, d);
  const We = Float64Array.from(Wd); // tied init
  const be = new Float64Array(k);

  const params = [We, be, Wd];
  const m = params.map((p) => new Float64Array(p.length));
  const v = params.map((p) => new Float64Array(p.length));
  let step = 0;
  const B = 32;
  const order = X.map((_, i) => i);
  const a = new Float64Array(k), xc = new Float64Array(d), r = new Float64Array(d), ga = new Float64Array(k);

  for (let ep = 0; ep < epochs; ep++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    for (let s = 0; s < n; s += B) {
      const grads = params.map((p) => new Float64Array(p.length));
      const [gWe, gbe, gWd] = grads;
      const batch = order.slice(s, s + B);
      for (const idx of batch) {
        const x = X[idx];
        for (let j = 0; j < d; j++) xc[j] = x[j] - bd[j];
        for (let f = 0; f < k; f++) {
          let z = be[f];
          const o = f * d;
          for (let j = 0; j < d; j++) z += We[o + j] * xc[j];
          a[f] = z > 0 ? z : 0;
        }
        // residual r = recon - x  (recon = Wd^T a + bd)
        for (let j = 0; j < d; j++) r[j] = -xc[j];
        for (let f = 0; f < k; f++) if (a[f] > 0) { const o = f * d; for (let j = 0; j < d; j++) r[j] += a[f] * Wd[o + j]; }
        // grads: dL/drecon = 2r ; dL/da = 2 Wd r + l1
        for (let f = 0; f < k; f++) {
          const o = f * d;
          if (a[f] > 0) for (let j = 0; j < d; j++) gWd[o + j] += 2 * a[f] * r[j];
          if (a[f] <= 0) { ga[f] = 0; continue; }
          let g = l1;
          for (let j = 0; j < d; j++) g += 2 * Wd[o + j] * r[j];
          ga[f] = g;
          gbe[f] += g;
          for (let j = 0; j < d; j++) gWe[o + j] += g * xc[j];
        }
      }
      step++;
      params.forEach((p, pi) => {
        const g = grads[pi], mm = m[pi], vv = v[pi];
        for (let i = 0; i < p.length; i++) {
          const gi = g[i] / batch.length;
          mm[i] = 0.9 * mm[i] + 0.1 * gi;
          vv[i] = 0.999 * vv[i] + 0.001 * gi * gi;
          const mh = mm[i] / (1 - 0.9 ** step), vh = vv[i] / (1 - 0.999 ** step);
          p[i] -= (lr * mh) / (Math.sqrt(vh) + 1e-8);
        }
      });
      normRows(Wd, k, d);
    }
  }
  return { d, k, We, be, Wd, bd };
}

function normRows(W: Float64Array, k: number, d: number) {
  for (let f = 0; f < k; f++) {
    let s = 0; const o = f * d;
    for (let j = 0; j < d; j++) s += W[o + j] ** 2;
    s = Math.sqrt(s) || 1;
    for (let j = 0; j < d; j++) W[o + j] /= s;
  }
}

export function activations(sae: SAE, x: number[]): number[] {
  const out: number[] = [];
  for (let f = 0; f < sae.k; f++) {
    let z = sae.be[f]; const o = f * sae.d;
    for (let j = 0; j < sae.d; j++) z += sae.We[o + j] * (x[j] - sae.bd[j]);
    out.push(z > 0 ? z : 0);
  }
  return out;
}

export function conceptVectors(sae: SAE): number[][] {
  return Array.from({ length: sae.k }, (_, f) => Array.from(sae.Wd.subarray(f * sae.d, (f + 1) * sae.d)));
}

/** tool_4 match: top-activating sentences for each concept. */
export function topActivating(sae: SAE, X: number[][], texts: string[], n = 6): { examples: string[]; maxAct: number; freq: number }[] {
  const acts = X.map((x) => activations(sae, x));
  return Array.from({ length: sae.k }, (_, f) => {
    const ranked = acts.map((a, i) => ({ i, a: a[f] })).filter((e) => e.a > 0).sort((p, q) => q.a - p.a);
    return { examples: ranked.slice(0, n).map((e) => texts[e.i]), maxAct: ranked[0]?.a ?? 0, freq: ranked.length / X.length };
  });
}
