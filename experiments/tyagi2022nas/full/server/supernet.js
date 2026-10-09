// weights_1: shared parameters for the whole template (one-shot / weight sharing).
// Each operation path (edge+op) owns its own parameters; any candidate architecture reuses them.
import { randomMask, maskToArch, pathKey } from './template.js';

const LR = 0.004, CLIP = 1.0, B1 = 0.9, B2 = 0.999, EPS = 1e-8;

export function createWeights() {
  return { params: new Map(), adam: new Map(), step: 0 };
}

function param(weights, name, size, fanIn, rng, zero = false) {
  let p = weights.params.get(name);
  if (!p || p.length !== size) {
    p = new Float64Array(size);
    if (!zero) {
      const s = Math.sqrt(2 / fanIn);
      for (let i = 0; i < size; i++) p[i] = rng.normal() * s;
    }
    weights.params.set(name, p);
    weights.adam.delete(name);
  }
  return p;
}

// Ensure parameters exist for every path of the (possibly edited) template.
// Existing parameters are carried forward unchanged; new paths get fresh initialisation.
export function syncWeights(weights, template, rng) {
  const H = template.hidden;
  param(weights, 'stem.W', template.inputs * H, template.inputs, rng);
  param(weights, 'stem.b', H, 1, rng, true);
  param(weights, 'head.W', H * template.classes, H, rng);
  param(weights, 'head.b', template.classes, 1, rng, true);
  for (const c of template.cells) for (const e of c.edges) for (const op of e.ops) {
    if (op === 'skip' || op === 'zero') continue;
    const pk = pathKey(e.key, op);
    param(weights, `${pk}.W`, H * H, H * 4, rng); // smaller init: node inputs are summed
    param(weights, `${pk}.b`, H, 1, rng, true);
  }
}

// --- small dense helpers on row-major Float64Arrays ---
function affine(X, W, b, B, nin, nout) {
  const Z = new Float64Array(B * nout);
  for (let r = 0; r < B; r++) {
    const xo = r * nin, zo = r * nout;
    for (let o = 0; o < nout; o++) Z[zo + o] = b[o];
    for (let i = 0; i < nin; i++) {
      const x = X[xo + i];
      if (x === 0) continue;
      const wo = i * nout;
      for (let o = 0; o < nout; o++) Z[zo + o] += x * W[wo + o];
    }
  }
  return Z;
}

function affineBackward(X, W, dZ, B, nin, nout, dW, db, needDx) {
  const dX = needDx ? new Float64Array(B * nin) : null;
  for (let r = 0; r < B; r++) {
    const xo = r * nin, zo = r * nout;
    for (let o = 0; o < nout; o++) db[o] += dZ[zo + o];
    for (let i = 0; i < nin; i++) {
      const x = X[xo + i];
      const wo = i * nout;
      let acc = 0;
      for (let o = 0; o < nout; o++) {
        const g = dZ[zo + o];
        dW[wo + o] += x * g;
        acc += g * W[wo + o];
      }
      if (dX) dX[xo + i] = acc;
    }
  }
  return dX;
}

function toMatrix(rows) {
  const F = rows[0].x.length;
  const X = new Float64Array(rows.length * F);
  rows.forEach((r, i) => r.x.forEach((v, j) => (X[i * F + j] = v)));
  return X;
}

// Forward pass of one candidate architecture with the shared weights.
// Cell output = output node + cell input (residual), so an all-"zero" cell stays an identity.
export function forward(weights, template, arch, rows, keepTape = false) {
  const H = template.hidden, F = template.inputs, C = template.classes, B = rows.length;
  const P = weights.params;
  const X = toMatrix(rows);
  const stemZ = affine(X, P.get('stem.W'), P.get('stem.b'), B, F, H);
  let h = stemZ.map((v) => (v > 0 ? v : 0));
  const tape = { X, stemZ, cells: [] };
  for (const edges of arch.cells) {
    const n = edges.reduce((m, e) => Math.max(m, e.to), 0);
    const nodes = [h];
    const recs = [];
    for (let j = 1; j <= n; j++) {
      const acc = new Float64Array(B * H);
      for (const e of edges) {
        if (e.to !== j || e.op === 'zero') continue;
        const x = nodes[e.from];
        let out;
        if (e.op === 'skip') out = x;
        else {
          const pk = pathKey(e.key, e.op);
          out = affine(x, P.get(`${pk}.W`), P.get(`${pk}.b`), B, H, H);
          if (e.op === 'relu') out = out.map((v) => (v > 0 ? v : 0));
          else if (e.op === 'tanh') out = out.map(Math.tanh);
        }
        for (let k = 0; k < acc.length; k++) acc[k] += out[k];
        if (keepTape) recs.push({ e, x, out });
      }
      nodes.push(acc);
    }
    const next = new Float64Array(B * H);
    for (let k = 0; k < next.length; k++) next[k] = nodes[n][k] + nodes[0][k];
    if (keepTape) tape.cells.push({ n, recs });
    h = next;
  }
  const logits = affine(h, P.get('head.W'), P.get('head.b'), B, H, C);
  tape.h = h;
  return { logits, tape };
}

function softmaxLoss(logits, rows, C) {
  const B = rows.length;
  const d = new Float64Array(logits.length);
  let loss = 0, correct = 0;
  for (let r = 0; r < B; r++) {
    const o = r * C;
    let m = -Infinity, arg = 0;
    for (let c = 0; c < C; c++) if (logits[o + c] > m) { m = logits[o + c]; arg = c; }
    let s = 0;
    for (let c = 0; c < C; c++) s += Math.exp(logits[o + c] - m);
    const y = rows[r].y;
    loss += -(logits[o + y] - m - Math.log(s));
    if (arg === y) correct++;
    for (let c = 0; c < C; c++) d[o + c] = (Math.exp(logits[o + c] - m) / s - (c === y ? 1 : 0)) / B;
  }
  return { loss: loss / B, acc: correct / B, dlogits: d };
}

function backward(weights, template, arch, rows, tape, dlogits) {
  const H = template.hidden, F = template.inputs, C = template.classes, B = rows.length;
  const P = weights.params;
  const grads = new Map();
  const g = (name) => {
    if (!grads.has(name)) grads.set(name, new Float64Array(P.get(name).length));
    return grads.get(name);
  };
  let dh = affineBackward(tape.h, P.get('head.W'), dlogits, B, H, C, g('head.W'), g('head.b'), true);
  for (let ci = tape.cells.length - 1; ci >= 0; ci--) {
    const { n, recs } = tape.cells[ci];
    const dnodes = Array.from({ length: n + 1 }, () => new Float64Array(B * H));
    for (let k = 0; k < dh.length; k++) { dnodes[n][k] += dh[k]; dnodes[0][k] += dh[k]; }
    for (let j = n; j >= 1; j--) {
      for (const { e, x, out } of recs) {
        if (e.to !== j) continue;
        const dout = dnodes[j];
        if (e.op === 'skip') {
          for (let k = 0; k < dout.length; k++) dnodes[e.from][k] += dout[k];
          continue;
        }
        const dz = new Float64Array(dout.length);
        for (let k = 0; k < dz.length; k++) {
          if (e.op === 'relu') dz[k] = out[k] > 0 ? dout[k] : 0;
          else if (e.op === 'tanh') dz[k] = dout[k] * (1 - out[k] * out[k]);
          else dz[k] = dout[k];
        }
        const pk = pathKey(e.key, e.op);
        const dx = affineBackward(x, P.get(`${pk}.W`), dz, B, H, H, g(`${pk}.W`), g(`${pk}.b`), true);
        for (let k = 0; k < dx.length; k++) dnodes[e.from][k] += dx[k];
      }
    }
    dh = dnodes[0];
  }
  const dstem = new Float64Array(dh.length);
  for (let k = 0; k < dh.length; k++) dstem[k] = tape.stemZ[k] > 0 ? dh[k] : 0;
  affineBackward(tape.X, P.get('stem.W'), dstem, B, F, H, g('stem.W'), g('stem.b'), false);
  return grads;
}

function adamUpdate(weights, grads) {
  weights.step++;
  // Global gradient-norm clipping keeps single-path training stable over long runs.
  let sq = 0;
  for (const gr of grads.values()) for (let i = 0; i < gr.length; i++) sq += gr[i] * gr[i];
  const scale = Math.min(1, CLIP / (Math.sqrt(sq) + 1e-12));
  if (scale < 1) for (const gr of grads.values()) for (let i = 0; i < gr.length; i++) gr[i] *= scale;
  for (const [name, gr] of grads) {
    const p = weights.params.get(name);
    let st = weights.adam.get(name);
    if (!st) { st = { m: new Float64Array(p.length), v: new Float64Array(p.length), t: 0 }; weights.adam.set(name, st); }
    st.t++;
    const bc1 = 1 - B1 ** st.t, bc2 = 1 - B2 ** st.t;
    for (let i = 0; i < p.length; i++) {
      st.m[i] = B1 * st.m[i] + (1 - B1) * gr[i];
      st.v[i] = B2 * st.v[i] + (1 - B2) * gr[i] * gr[i];
      p[i] -= (LR * st.m[i] / bc1) / (Math.sqrt(st.v[i] / bc2) + EPS);
    }
  }
}

// [tool train]: single-path one-shot training. Each minibatch trains one uniformly sampled
// sub-network of the template, so all operation paths share and train the same weights.
export function trainSteps(weights, template, dataset, rng, steps = 10, batch = 32) {
  const losses = [];
  for (let s = 0; s < steps; s++) {
    const rows = Array.from({ length: batch }, () => rng.pick(dataset.train));
    const arch = maskToArch(template, randomMask(template, rng));
    const { logits, tape } = forward(weights, template, arch, rows, true);
    const { loss, dlogits } = softmaxLoss(logits, rows, template.classes);
    adamUpdate(weights, backward(weights, template, arch, rows, tape, dlogits));
    losses.push(loss);
  }
  return losses;
}

// [tool evaluate]: accuracy of one candidate with inherited shared weights (no retraining).
export function evaluateArch(weights, template, arch, rows) {
  const { logits } = forward(weights, template, arch, rows);
  return softmaxLoss(logits, rows, template.classes).acc;
}
