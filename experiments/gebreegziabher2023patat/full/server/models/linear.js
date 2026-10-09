// model_1 — linear classification model over rule matches (one logistic regression per code).

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/**
 * model_1 train.
 * @param {number[][]} X binary feature rows (one column per prediction pattern)
 * @param {number[]} y labels 0/1
 * @param {number[]} [sampleWeight]
 * @returns {{bias:number, w:number[]}}
 */
export function trainLogistic(X, y, sampleWeight, { lambda = 0.05, iters = 400, lr = 0.5 } = {}) {
  const d = X[0]?.length ?? 0;
  const w = new Array(d).fill(0);
  let bias = 0;
  const n = X.length;
  if (!n) return { bias: -2, w };
  const sw = sampleWeight || new Array(n).fill(1);
  const W = sw.reduce((a, b) => a + b, 0);
  for (let it = 0; it < iters; it++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = bias;
      for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const err = (sigmoid(z) - y[i]) * sw[i];
      gb += err;
      for (let j = 0; j < d; j++) gw[j] += err * X[i][j];
    }
    bias -= (lr * gb) / W;
    for (let j = 0; j < d; j++) w[j] -= lr * (gw[j] / W + lambda * w[j]);
  }
  return { bias, w };
}

export function predictProb(model, x) {
  let z = model.bias;
  for (let j = 0; j < x.length; j++) z += model.w[j] * x[j];
  return sigmoid(z);
}
