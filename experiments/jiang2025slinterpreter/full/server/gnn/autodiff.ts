// Minimal reverse-mode autodiff over dense row-major matrices, enough for a small
// relational GCN. Each op records a backward closure on a tape.

export class Mat {
  grad: Float64Array;
  constructor(public rows: number, public cols: number, public data = new Float64Array(rows * cols)) {
    this.grad = new Float64Array(rows * cols);
  }
  static randn(rows: number, cols: number, rnd: () => number, scale: number) {
    const m = new Mat(rows, cols);
    for (let i = 0; i < m.data.length; i++) {
      const u = Math.max(rnd(), 1e-12);
      const v = rnd();
      m.data[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * scale;
    }
    return m;
  }
  static fill(rows: number, cols: number, value: number) {
    const m = new Mat(rows, cols);
    m.data.fill(value);
    return m;
  }
}

/** Sparse matrix in CSR-like list form; constant (no gradient). */
export interface Sparse {
  n: number;
  rowsIdx: Int32Array[];
  vals: Float64Array[];
}

export class Tape {
  private ops: (() => void)[] = [];

  backward(loss: Mat) {
    loss.grad[0] = 1;
    for (let i = this.ops.length - 1; i >= 0; i--) this.ops[i]();
    this.ops = [];
  }

  matmul(a: Mat, b: Mat): Mat {
    const out = new Mat(a.rows, b.cols);
    const { rows: n, cols: k } = a;
    const m = b.cols;
    for (let i = 0; i < n; i++)
      for (let p = 0; p < k; p++) {
        const av = a.data[i * k + p];
        if (av === 0) continue;
        for (let j = 0; j < m; j++) out.data[i * m + j] += av * b.data[p * m + j];
      }
    this.ops.push(() => {
      for (let i = 0; i < n; i++)
        for (let p = 0; p < k; p++) {
          let ga = 0;
          const av = a.data[i * k + p];
          for (let j = 0; j < m; j++) {
            const g = out.grad[i * m + j];
            ga += g * b.data[p * m + j];
            b.grad[p * m + j] += av * g;
          }
          a.grad[i * k + p] += ga;
        }
    });
    return out;
  }

  /** out = sum_r softplus(alpha[r]) * (A_r @ x); gradient flows to x and alpha. */
  relationalAggregate(adj: Sparse[], x: Mat, alpha: Mat): Mat {
    const R = adj.length;
    const c = x.cols;
    const parts: Mat[] = adj.map((A) => {
      const p = new Mat(x.rows, c);
      for (let u = 0; u < A.n; u++) {
        const idx = A.rowsIdx[u];
        const val = A.vals[u];
        for (let t = 0; t < idx.length; t++) {
          const v = idx[t];
          const w = val[t];
          for (let j = 0; j < c; j++) p.data[u * c + j] += w * x.data[v * c + j];
        }
      }
      return p;
    });
    const sp = Array.from({ length: R }, (_, r) => Math.log1p(Math.exp(alpha.data[r])));
    const out = new Mat(x.rows, c);
    for (let r = 0; r < R; r++) for (let i = 0; i < out.data.length; i++) out.data[i] += sp[r] * parts[r].data[i];
    this.ops.push(() => {
      for (let r = 0; r < R; r++) {
        let g = 0;
        for (let i = 0; i < out.data.length; i++) g += out.grad[i] * parts[r].data[i];
        alpha.grad[r] += g * (1 / (1 + Math.exp(-alpha.data[r])));
        const A = adj[r];
        for (let u = 0; u < A.n; u++) {
          const idx = A.rowsIdx[u];
          const val = A.vals[u];
          for (let t = 0; t < idx.length; t++) {
            const v = idx[t];
            const w = val[t] * sp[r];
            for (let j = 0; j < c; j++) x.grad[v * c + j] += w * out.grad[u * c + j];
          }
        }
      }
    });
    return out;
  }

  add(a: Mat, b: Mat): Mat {
    const out = new Mat(a.rows, a.cols);
    const broadcast = b.rows === 1 && a.rows !== 1;
    for (let i = 0; i < a.rows; i++)
      for (let j = 0; j < a.cols; j++) out.data[i * a.cols + j] = a.data[i * a.cols + j] + b.data[(broadcast ? 0 : i) * a.cols + j];
    this.ops.push(() => {
      for (let i = 0; i < a.rows; i++)
        for (let j = 0; j < a.cols; j++) {
          const g = out.grad[i * a.cols + j];
          a.grad[i * a.cols + j] += g;
          b.grad[(broadcast ? 0 : i) * a.cols + j] += g;
        }
    });
    return out;
  }

  relu(a: Mat): Mat {
    const out = new Mat(a.rows, a.cols);
    for (let i = 0; i < a.data.length; i++) out.data[i] = a.data[i] > 0 ? a.data[i] : 0;
    this.ops.push(() => {
      for (let i = 0; i < a.data.length; i++) if (a.data[i] > 0) a.grad[i] += out.grad[i];
    });
    return out;
  }

  /** DistMult logits for pairs: s_k = sum_j h[a_k,j] * d[j] * h[b_k,j] + bias */
  pairLogits(h: Mat, d: Mat, bias: Mat, pa: Int32Array, pb: Int32Array): Mat {
    const c = h.cols;
    const out = new Mat(pa.length, 1);
    for (let k = 0; k < pa.length; k++) {
      let s = bias.data[0];
      for (let j = 0; j < c; j++) s += h.data[pa[k] * c + j] * d.data[j] * h.data[pb[k] * c + j];
      out.data[k] = s;
    }
    this.ops.push(() => {
      for (let k = 0; k < pa.length; k++) {
        const g = out.grad[k];
        bias.grad[0] += g;
        for (let j = 0; j < c; j++) {
          const ha = h.data[pa[k] * c + j];
          const hb = h.data[pb[k] * c + j];
          h.grad[pa[k] * c + j] += g * d.data[j] * hb;
          h.grad[pb[k] * c + j] += g * d.data[j] * ha;
          d.grad[j] += g * ha * hb;
        }
      }
    });
    return out;
  }

  /** mean binary cross-entropy with logits; returns 1x1 */
  bce(logits: Mat, labels: Float64Array): Mat {
    const n = logits.rows;
    const out = new Mat(1, 1);
    let loss = 0;
    for (let k = 0; k < n; k++) {
      const z = logits.data[k];
      loss += Math.max(z, 0) - z * labels[k] + Math.log1p(Math.exp(-Math.abs(z)));
    }
    out.data[0] = loss / n;
    this.ops.push(() => {
      for (let k = 0; k < n; k++) logits.grad[k] += (out.grad[0] * (1 / (1 + Math.exp(-logits.data[k])) - labels[k])) / n;
    });
    return out;
  }
}

export class Adam {
  private m: Float64Array[];
  private v: Float64Array[];
  private t = 0;
  constructor(private params: Mat[], private lr = 0.01, private wd = 1e-4, private b1 = 0.9, private b2 = 0.999) {
    this.m = params.map((p) => new Float64Array(p.data.length));
    this.v = params.map((p) => new Float64Array(p.data.length));
  }
  zeroGrad() {
    for (const p of this.params) p.grad.fill(0);
  }
  step() {
    this.t++;
    this.params.forEach((p, pi) => {
      const m = this.m[pi];
      const v = this.v[pi];
      for (let i = 0; i < p.data.length; i++) {
        const g = p.grad[i] + this.wd * p.data[i];
        m[i] = this.b1 * m[i] + (1 - this.b1) * g;
        v[i] = this.b2 * v[i] + (1 - this.b2) * g * g;
        const mh = m[i] / (1 - this.b1 ** this.t);
        const vh = v[i] / (1 - this.b2 ** this.t);
        p.data[i] -= (this.lr * mh) / (Math.sqrt(vh) + 1e-8);
      }
    });
  }
}
