// template (artifact graph), weights (artifact numeric), training_loss (evaluation numeric).
// A one-shot supernet: stem (in→H), L choice layers each with candidate ops (H→H), head (H→classes).
// An architecture is a path through the template: one op per layer.
import { makeRng } from './rng.mjs';

export const OP_KINDS = ['relu', 'tanh', 'sigmoid', 'residual', 'identity'];
export const PARAMETRIC = new Set(['relu', 'tanh', 'sigmoid', 'residual']);

// [tool select] dataset_1 -> template_1: a default supernet template sized to the dataset.
export function defaultTemplate(ds) {
  const d = ds.features.length;
  return {
    hidden: d <= 3 ? 16 : 32,
    epochs: 60,
    lr: 0.01,
    batch: 32,
    layers: Array.from({ length: 4 }, () => ({ ops: OP_KINDS.map((kind) => ({ kind, enabled: true })) })),
  };
}

// Validate a human-edited template (human modify). Throws on invalid input.
export function validateTemplate(t) {
  const err = (m) => { throw new Error('template: ' + m); };
  if (!t || !Array.isArray(t.layers)) err('layers missing');
  if (t.layers.length < 1 || t.layers.length > 8) err('need 1–8 layers');
  if (![4, 8, 16, 32, 64].includes(+t.hidden)) err('hidden width must be 4, 8, 16, 32 or 64');
  if (!(+t.epochs >= 1 && +t.epochs <= 200)) err('epochs must be 1–200');
  if (!(+t.lr > 0 && +t.lr <= 1)) err('learning rate must be in (0, 1]');
  if (!(+t.batch >= 4 && +t.batch <= 512)) err('batch must be 4–512');
  const layers = t.layers.map((l, i) => {
    const ops = OP_KINDS.map((kind) => ({ kind, enabled: !!(l.ops || []).find((o) => o.kind === kind && o.enabled) }));
    if (!ops.some((o) => o.enabled)) err(`layer ${i + 1} has no enabled op`);
    return { ops };
  });
  return { hidden: +t.hidden, epochs: +t.epochs, lr: +t.lr, batch: +t.batch, layers };
}

export function sameShape(a, b) {
  return a && b && a.hidden === b.hidden && a.layers.length === b.layers.length;
}

const param = (size, scale, rng) => {
  const data = new Float64Array(size);
  if (scale) for (let i = 0; i < size; i++) data[i] = rng.normal() * scale;
  return { data, m: new Float64Array(size), v: new Float64Array(size), t: 0 };
};

export function initSupernet(template, inDim, outDim, seed = 1) {
  const rng = makeRng(seed), H = template.hidden;
  const he = (fanIn) => Math.sqrt(2 / fanIn);
  return {
    inDim, outDim, H, L: template.layers.length,
    stem: { W: param(inDim * H, he(inDim), rng), b: param(H, 0, rng) },
    layers: template.layers.map(() => Object.fromEntries(
      OP_KINDS.filter((k) => PARAMETRIC.has(k)).map((k) => [k, { W: param(H * H, k === 'residual' ? he(H) * 0.5 : he(H), rng), b: param(H, 0, rng) }]))),
    head: { W: param(H * outDim, Math.sqrt(1 / H), rng), b: param(outDim, 0, rng) },
  };
}

// --- dense helpers on row-major Float64Arrays ---
function affine(X, n, a, W, b, out) { // out = X W + b, X n×a, W a×c
  const c = b.length;
  for (let i = 0; i < n; i++) {
    const o = i * c;
    for (let k = 0; k < c; k++) out[o + k] = b[k];
    for (let j = 0; j < a; j++) {
      const x = X[i * a + j];
      if (x === 0) continue;
      const w = j * c;
      for (let k = 0; k < c; k++) out[o + k] += x * W[w + k];
    }
  }
  return out;
}
function gradW(X, n, a, dZ, c, gW, gb) { // gW = X^T dZ, gb = sum dZ
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < c; k++) gb[k] += dZ[i * c + k];
    for (let j = 0; j < a; j++) {
      const x = X[i * a + j];
      if (x === 0) continue;
      const w = j * c;
      for (let k = 0; k < c; k++) gW[w + k] += x * dZ[i * c + k];
    }
  }
}
function backInput(dZ, n, c, W, a) { // dX = dZ W^T
  const dX = new Float64Array(n * a);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < a; j++) {
      let s = 0;
      const w = j * c;
      for (let k = 0; k < c; k++) s += dZ[i * c + k] * W[w + k];
      dX[i * a + j] = s;
    }
  return dX;
}
const act = {
  relu: (z) => (z > 0 ? z : 0),
  tanh: Math.tanh,
  sigmoid: (z) => 1 / (1 + Math.exp(-z)),
};
const dact = { // derivative given z and a=act(z)
  relu: (z) => (z > 0 ? 1 : 0),
  tanh: (z, a) => 1 - a * a,
  sigmoid: (z, a) => a * (1 - a),
};

export function toMatrix(rows) {
  const n = rows.length, d = rows[0].length, X = new Float64Array(n * d);
  rows.forEach((r, i) => r.forEach((v, j) => (X[i * d + j] = v)));
  return X;
}

// Forward pass of one path (arch.ops: op kind per layer). Returns logits and cache.
export function forward(net, ops, X, n) {
  const H = net.H;
  const z0 = affine(X, n, net.inDim, net.stem.W.data, net.stem.b.data, new Float64Array(n * H));
  let h = z0.map((v) => (v > 0 ? v : 0));
  const cache = [{ z: z0, hIn: X }];
  ops.forEach((kind, l) => {
    const hIn = h;
    if (kind === 'identity') { cache.push({ kind, hIn }); return; }
    const p = net.layers[l][kind];
    const z = affine(hIn, n, H, p.W.data, p.b.data, new Float64Array(n * H));
    const f = kind === 'residual' ? act.relu : act[kind];
    const a = z.map(f);
    h = kind === 'residual' ? a.map((v, i) => v + hIn[i]) : a;
    cache.push({ kind, hIn, z, a });
  });
  const logits = affine(h, n, H, net.head.W.data, net.head.b.data, new Float64Array(n * net.outDim));
  return { logits, h, cache };
}

function softmaxLoss(logits, y, n, C) {
  const dlog = new Float64Array(n * C);
  let loss = 0;
  for (let i = 0; i < n; i++) {
    let m = -Infinity;
    for (let k = 0; k < C; k++) m = Math.max(m, logits[i * C + k]);
    let s = 0;
    for (let k = 0; k < C; k++) s += Math.exp(logits[i * C + k] - m);
    for (let k = 0; k < C; k++) {
      const p = Math.exp(logits[i * C + k] - m) / s;
      dlog[i * C + k] = (p - (k === y[i] ? 1 : 0)) / n;
      if (k === y[i]) loss -= Math.log(Math.max(p, 1e-12));
    }
  }
  return { loss: loss / n, dlog };
}

function adam(p, g, lr, b1 = 0.9, b2 = 0.999, eps = 1e-8) {
  p.t += 1;
  const c1 = 1 - b1 ** p.t, c2 = 1 - b2 ** p.t;
  for (let i = 0; i < g.length; i++) {
    p.m[i] = b1 * p.m[i] + (1 - b1) * g[i];
    p.v[i] = b2 * p.v[i] + (1 - b2) * g[i] * g[i];
    p.data[i] -= (lr * (p.m[i] / c1)) / (Math.sqrt(p.v[i] / c2) + eps);
  }
}

// One SGD step on a single path. Returns the batch loss.
export function trainStep(net, ops, X, y, n, lr) {
  const { H, outDim: C } = net;
  const { logits, h, cache } = forward(net, ops, X, n);
  const { loss, dlog } = softmaxLoss(logits, y, n, C);
  const gWh = new Float64Array(H * C), gbh = new Float64Array(C);
  gradW(h, n, H, dlog, C, gWh, gbh);
  let dh = backInput(dlog, n, C, net.head.W.data, H);
  const updates = [[net.head.W, gWh], [net.head.b, gbh]];
  for (let l = ops.length - 1; l >= 0; l--) {
    const c = cache[l + 1];
    if (c.kind === 'identity') continue;
    const p = net.layers[l][c.kind];
    const d = c.kind === 'residual' ? dact.relu : dact[c.kind];
    const dz = new Float64Array(n * H);
    for (let i = 0; i < dz.length; i++) dz[i] = dh[i] * d(c.z[i], c.a[i]);
    const gW = new Float64Array(H * H), gb = new Float64Array(H);
    gradW(c.hIn, n, H, dz, H, gW, gb);
    const dIn = backInput(dz, n, H, p.W.data, H);
    if (c.kind === 'residual') for (let i = 0; i < dIn.length; i++) dIn[i] += dh[i];
    dh = dIn;
    updates.push([p.W, gW], [p.b, gb]);
  }
  const z0 = cache[0].z, dz0 = new Float64Array(n * H);
  for (let i = 0; i < dz0.length; i++) dz0[i] = z0[i] > 0 ? dh[i] : 0;
  const gW0 = new Float64Array(net.inDim * H), gb0 = new Float64Array(H);
  gradW(X, n, net.inDim, dz0, H, gW0, gb0);
  updates.push([net.stem.W, gW0], [net.stem.b, gb0]);
  for (const [p, g] of updates) adam(p, g, lr);
  return loss;
}

export function enabledOps(template, l) {
  return template.layers[l].ops.filter((o) => o.enabled).map((o) => o.kind);
}

export function sampleOps(template, rng) {
  return template.layers.map((_, l) => { const e = enabledOps(template, l); return e[rng.int(e.length)]; });
}

const tick = () => new Promise((r) => setImmediate(r));

// [tool train] dataset_1 + template_2 -> weights_1 + training_loss_1.
// Single-path one-shot training: each minibatch trains one uniformly sampled path.
// `opsFor` lets the same loop train a fixed standalone architecture (process 6).
export async function trainSupernet(net, template, data, { seed = 3, onEpoch, opsFor, shouldStop } = {}) {
  const rng = makeRng(seed);
  const n = data.y.length, d = net.inDim, B = template.batch;
  const losses = [];
  const order = [...Array(n).keys()];
  for (let e = 0; e < template.epochs; e++) {
    rng.shuffle(order);
    let sum = 0, cnt = 0;
    for (let s = 0; s < n; s += B) {
      const idx = order.slice(s, s + B), m = idx.length;
      const Xb = new Float64Array(m * d);
      idx.forEach((r, i) => data.X[r].forEach((v, j) => (Xb[i * d + j] = v)));
      const yb = idx.map((r) => data.y[r]);
      const ops = opsFor ? opsFor() : sampleOps(template, rng);
      sum += trainStep(net, ops, Xb, yb, m, template.lr) * m;
      cnt += m;
    }
    losses.push(sum / cnt);
    onEpoch?.(e + 1, losses);
    await tick();
    if (shouldStop?.()) break;
  }
  return losses;
}

// [tool evaluate] accuracy of a path on a split using the (shared) weights.
export function accuracy(net, ops, data) {
  const n = data.y.length;
  const { logits } = forward(net, ops, data.Xm || (data.Xm = toMatrix(data.X)), n);
  const C = net.outDim;
  let ok = 0;
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let k = 1; k < C; k++) if (logits[i * C + k] > logits[i * C + best]) best = k;
    if (best === data.y[i]) ok++;
  }
  return ok / n;
}

export function paramCount(ops, H, inDim, outDim) {
  return inDim * H + H + ops.filter((k) => PARAMETRIC.has(k)).length * (H * H + H) + H * outDim + outDim;
}
