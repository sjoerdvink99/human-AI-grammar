// tool_3: deterministic analysis.
//   Process 7, [tool_3 extract]: image_ratings -> perceptual_factors (PCA on correlations + varimax)
//   Process 8, [tool_3 match]:   selected_robot + voice_configs -> visual_voice_candidates + visual_similarities
//   Process 9, [tool_3 match]:   target_profile + perceptual_factors + image_ratings + voice_configs
//                                -> profile_voice_candidates + profile_similarities

/** Symmetric eigen-decomposition (Jacobi). Returns eigenvalues desc with column eigenvectors. */
export function eigSym(A) {
  const n = A.length;
  const a = A.map((r) => [...r]);
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-12) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < n; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < n; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [...Array(n).keys()].sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => v.map((row) => row[i])) };
}

/** Kaiser varimax rotation of a p x k loading matrix. */
export function varimax(L, iters = 100) {
  const p = L.length, k = L[0].length;
  const R = L.map((r) => [...r]);
  if (k < 2) return R;
  for (let it = 0; it < iters; it++) {
    let changed = false;
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
      let A = 0, B = 0, C = 0, D = 0;
      for (let r = 0; r < p; r++) {
        const u = R[r][i] ** 2 - R[r][j] ** 2, w = 2 * R[r][i] * R[r][j];
        A += u; B += w; C += u * u - w * w; D += 2 * u * w;
      }
      const phi = 0.25 * Math.atan2(D - (2 * A * B) / p, C - (A * A - B * B) / p);
      if (Math.abs(phi) < 1e-8) continue;
      changed = true;
      const c = Math.cos(phi), s = Math.sin(phi);
      for (let r = 0; r < p; r++) {
        const x = R[r][i], y = R[r][j];
        R[r][i] = c * x + s * y; R[r][j] = -s * x + c * y;
      }
    }
    if (!changed) break;
  }
  return R;
}

function invert(M) {
  const n = M.length;
  const a = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    [a[c], a[piv]] = [a[piv], a[c]];
    const d = a[c][c] || 1e-12;
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = a[r][c];
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((r) => r.slice(n));
}

/**
 * @param table { attributes, rows:[{item_id, means:{attr:number|null}}] }  (image_ratings)
 * @param opts  { nFactors?: number } — default: Kaiser criterion (eigenvalue > 1), at most 3
 */
export function extractFactors(table, opts = {}) {
  const rows = table.rows.filter((r) => table.attributes.some((a) => r.means[a] != null));
  const attrs = table.attributes.filter((a) => {
    const vals = rows.map((r) => r.means[a]).filter((v) => v != null);
    if (vals.length < 2) return false;
    const m = vals.reduce((s, v) => s + v, 0) / vals.length;
    return vals.some((v) => Math.abs(v - m) > 1e-9);
  });
  if (rows.length < 3 || attrs.length < 2) {
    throw new Error('need ratings for at least 3 images on at least 2 attributes with non-zero variance');
  }
  // column means/sd, missing cells imputed with the column mean
  const stats = attrs.map((a) => {
    const vals = rows.map((r) => r.means[a]).filter((v) => v != null);
    const m = vals.reduce((s, v) => s + v, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, vals.length - 1)) || 1;
    return { m, sd };
  });
  const Z = rows.map((r) => attrs.map((a, j) => ((r.means[a] ?? stats[j].m) - stats[j].m) / stats[j].sd));
  const n = Z.length, p = attrs.length;
  const Rm = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) =>
    Z.reduce((s, z) => s + z[i] * z[j], 0) / Math.max(1, n - 1)));
  const { values, vectors } = eigSym(Rm);
  const kaiser = values.filter((v) => v > 1).length;
  const k = Math.max(1, Math.min(opts.nFactors || Math.max(1, kaiser), 3, p, n - 1));
  let L = attrs.map((_, i) => Array.from({ length: k }, (_, f) => vectors[f][i] * Math.sqrt(Math.max(values[f], 0))));
  L = varimax(L);
  // orient each factor so its largest loading is positive
  for (let f = 0; f < k; f++) {
    const big = L.reduce((b, r) => (Math.abs(r[f]) > Math.abs(b) ? r[f] : b), 0);
    if (big < 0) L.forEach((r) => (r[f] = -r[f]));
  }
  // regression-style scores: Z L (L'L)^-1
  const LtL = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => L.reduce((s, r) => s + r[i] * r[j], 0)));
  const inv = invert(LtL);
  const scores = Z.map((z) => {
    const zl = Array.from({ length: k }, (_, f) => z.reduce((s, v, i) => s + v * L[i][f], 0));
    return Array.from({ length: k }, (_, f) => zl.reduce((s, v, g) => s + v * inv[g][f], 0));
  });
  const total = values.reduce((s, v) => s + Math.max(v, 0), 0) || 1;
  const factors = Array.from({ length: k }, (_, f) => {
    const sorted = attrs.map((a, i) => ({ a, l: L[i][f] })).sort((x, y) => Math.abs(y.l) - Math.abs(x.l));
    const name = sorted.slice(0, 2).map((s) => `${s.l < 0 ? '−' : ''}${s.a}`).join(' / ');
    return { id: `F${f + 1}`, name, variance_explained: L.reduce((s, r) => s + r[f] ** 2, 0) / p };
  });
  return {
    attributes: attrs,
    eigenvalues: values,
    variance_total: values.slice(0, k).reduce((s, v) => s + v, 0) / total,
    factors,
    loadings: attrs.map((a, i) => ({ attribute: a, values: L[i] })),
    scores: rows.map((r, i) => ({ item_id: r.item_id, values: scores[i] })),
    n_items: n,
  };
}

export function cosine(a, b) {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { d += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

/** Process 8: voices created for robots that look like the selected one. */
export function matchByVisual(selectedRobotId, voiceConfigs, features, limit = 6) {
  const f0 = features[selectedRobotId];
  if (!f0) throw new Error('no image features for the selected robot');
  const centred = (f) => { const m = f.reduce((s, v) => s + v, 0) / f.length; return f.map((v) => v - m); };
  const c0 = centred(f0);
  return voiceConfigs
    .filter((c) => c.voice && features[c.robot_id])
    .map((c) => ({ config: c, similarity: cosine(c0, centred(features[c.robot_id])) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}

/** Process 9: voices whose robot's factor scores are closest to the target profile. */
export function matchByProfile(target, factorsResult, voiceConfigs, limit = 6) {
  const k = factorsResult.factors.length;
  if (!Array.isArray(target) || target.length !== k || target.some((v) => !Number.isFinite(Number(v)))) {
    throw new Error(`target profile must have ${k} numeric values`);
  }
  const byItem = Object.fromEntries(factorsResult.scores.map((s) => [s.item_id, s.values]));
  return voiceConfigs
    .filter((c) => c.voice && byItem[c.robot_id])
    .map((c) => {
      const d = Math.sqrt(byItem[c.robot_id].reduce((s, v, i) => s + (v - Number(target[i])) ** 2, 0));
      return { config: c, similarity: 1 / (1 + d), distance: d, robot_scores: byItem[c.robot_id] };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}
