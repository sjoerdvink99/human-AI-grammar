// tool_3: factor analysis (process 7) and similarity-based voice retrieval (processes 8, 9).
import path from 'node:path';
import sharp from 'sharp';
import type { Candidate, PerceptualFactors, RatingTable } from '../shared/types.ts';
import { getDB, IMAGE_DIR, save } from './store.ts';

// ---------- linear algebra ----------

/** Jacobi eigen-decomposition of a symmetric matrix. Returns eigenvalues (desc) and column eigenvectors. */
export function eigSym(A: number[][]): { values: number[]; vectors: number[][] } {
  const n = A.length;
  const a = A.map((r) => [...r]);
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-12) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p], vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  const order = a.map((r, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => a[i][i]), vectors: v.map((row) => order.map((i) => row[i])) };
}

function matMul(A: number[][], B: number[][]): number[][] {
  return A.map((r) => B[0].map((_, j) => r.reduce((s, x, k) => s + x * B[k][j], 0)));
}
const T = (A: number[][]) => A[0].map((_, j) => A.map((r) => r[j]));

function inverse(M: number[][]): number[][] {
  const n = M.length;
  const a = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c] || 1e-12;
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = a[r][c];
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((r) => r.slice(n));
}

/** Varimax rotation with Kaiser normalisation. */
export function varimax(L: number[][], maxIter = 100): number[][] {
  const p = L.length, k = L[0].length;
  if (k < 2) return L;
  const h = L.map((r) => Math.sqrt(r.reduce((s, x) => s + x * x, 0)) || 1);
  let A = L.map((r, i) => r.map((x) => x / h[i]));
  for (let it = 0; it < maxIter; it++) {
    let changed = 0;
    for (let i = 0; i < k; i++)
      for (let j = i + 1; j < k; j++) {
        let u = 0, v = 0, U = 0, V = 0; // standard pairwise rotation
        for (let r = 0; r < p; r++) {
          const x = A[r][i], y = A[r][j];
          const uu = x * x - y * y, vv = 2 * x * y;
          u += uu; v += vv; U += uu * uu - vv * vv; V += 2 * uu * vv;
        }
        const num = V - (2 * u * v) / p;
        const den = U - (u * u - v * v) / p;
        const phi = Math.atan2(num, den) / 4;
        if (Math.abs(phi) < 1e-8) continue;
        changed++;
        const c = Math.cos(phi), s = Math.sin(phi);
        A = A.map((r) => {
          const nr = [...r];
          nr[i] = c * r[i] + s * r[j];
          nr[j] = -s * r[i] + c * r[j];
          return nr;
        });
      }
    if (!changed) break;
  }
  return A.map((r, i) => r.map((x) => x * h[i]));
}

/** [tool_3 extract]: image_ratings_1 → perceptual_factors_1 (principal-axis FA + Varimax). */
export function factorAnalysis(table: RatingTable, nFactors: number): PerceptualFactors {
  const rows = table.means.map((r, i) => ({ id: table.items[i], r })).filter(({ r }) => r.some((x) => x != null));
  if (rows.length < 3) throw new Error('need ratings for at least 3 robots');
  const p = table.attributes.length;
  // impute missing cells with the attribute mean
  const colMean = table.attributes.map((_, j) => {
    const xs = rows.map(({ r }) => r[j]).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 3;
  });
  const X = rows.map(({ r }) => r.map((x, j) => x ?? colMean[j]));
  const n = X.length;
  const sd = colMean.map((m, j) => Math.sqrt(X.reduce((s, r) => s + (r[j] - m) ** 2, 0) / Math.max(1, n - 1)));
  const Z = X.map((r) => r.map((x, j) => (sd[j] > 1e-9 ? (x - colMean[j]) / sd[j] : 0)));
  const R = Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) => (i === j ? 1 : Z.reduce((s, r) => s + r[i] * r[j], 0) / Math.max(1, n - 1))),
  );
  const first = eigSym(R);
  const k = Math.max(1, Math.min(nFactors, n - 1, first.values.filter((v) => v > 1e-6).length));
  // principal-axis iterations
  let comm = new Array(p).fill(1);
  let L: number[][] = [];
  for (let it = 0; it < 30; it++) {
    const Rr = R.map((r, i) => r.map((x, j) => (i === j ? comm[i] : x)));
    const { values, vectors } = eigSym(Rr);
    L = Array.from({ length: p }, (_, i) => Array.from({ length: k }, (_, f) => vectors[i][f] * Math.sqrt(Math.max(0, values[f]))));
    const next = L.map((r, i) => (sd[i] > 1e-9 ? Math.min(1, r.reduce((s, x) => s + x * x, 0)) : 0));
    const delta = next.reduce((s, x, i) => s + Math.abs(x - comm[i]), 0);
    comm = next;
    if (delta < 1e-4) break;
  }
  L = varimax(L);
  // orient each factor so its largest absolute loading is positive
  for (let f = 0; f < k; f++) {
    let best = 0;
    for (let i = 0; i < p; i++) if (Math.abs(L[i][f]) > Math.abs(best)) best = L[i][f];
    if (best < 0) L.forEach((r) => (r[f] = -r[f]));
  }
  // order factors by explained variance
  const varOf = (f: number) => L.reduce((s, r) => s + r[f] ** 2, 0);
  const order = Array.from({ length: k }, (_, f) => f).sort((a, b) => varOf(b) - varOf(a));
  L = L.map((r) => order.map((f) => r[f]));
  const variance = order.map((f) => varOf(f) / p);
  // factor scores (least squares): S = Z L (LᵀL)⁻¹
  const S = matMul(matMul(Z, L), inverse(matMul(T(L), L)));
  const robotScores: Record<string, number[]> = {};
  rows.forEach(({ id }, i) => (robotScores[id] = S[i]));
  const names = Array.from({ length: k }, (_, f) =>
    table.attributes
      .map((a, i) => ({ a, l: L[i][f] }))
      .sort((x, y) => Math.abs(y.l) - Math.abs(x.l))
      .slice(0, 2)
      .map(({ a, l }) => (l < 0 ? `not ${a}` : a))
      .join(' / '),
  );
  const scoreRange = Array.from({ length: k }, (_, f) => {
    const xs = Object.values(robotScores).map((s) => s[f]);
    return [Math.min(...xs), Math.max(...xs)] as [number, number];
  });
  return { attributes: table.attributes, names, loadings: L, variance, robotScores, scoreRange, createdAt: Date.now() };
}

// ---------- retrieval ----------

function matchedCandidates(): Omit<Candidate, 'similarity'>[] {
  const db = getDB();
  return db.robots
    .filter((r) => db.matchChains[r.id]?.done)
    .map((r) => ({ robot: r, config: db.matchChains[r.id].config, voiceUrl: db.matchChains[r.id].finalVoiceUrl ?? null }));
}

/** Visual descriptor of a robot image: 12×12 RGB thumbnail + coarse colour histogram. */
async function imageFeatures(robotId: string): Promise<number[]> {
  const db = getDB();
  if (db.imageFeatures[robotId]) return db.imageFeatures[robotId];
  const robot = db.robots.find((r) => r.id === robotId)!;
  const file = path.join(IMAGE_DIR, path.basename(robot.imageUrl));
  const { data } = await sharp(file).flatten({ background: '#ffffff' }).resize(12, 12, { fit: 'contain', background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = [...data].map((x) => x / 255);
  const hist = new Array(27).fill(0);
  for (let i = 0; i < px.length; i += 3) {
    const b = (v: number) => Math.min(2, Math.floor(v * 3));
    hist[b(px[i]) * 9 + b(px[i + 1]) * 3 + b(px[i + 2])] += 1 / (px.length / 3);
  }
  const f = [...px, ...hist.map((h) => h * 4)];
  db.imageFeatures[robotId] = f;
  save();
  return f;
}

function cosine(a: number[], b: number[]): number {
  const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    ab += x * y; aa += x * x; bb += y * y;
  }
  return ab / (Math.sqrt(aa * bb) || 1);
}

/** Process 8 [tool_3 match]: selected_robot_1 + voice_configs_1* → visual_voice_candidates_1* + visual_similarities_1*. */
export async function matchByRobot(selectedRobotId: string, k = 5): Promise<Candidate[]> {
  const target = await imageFeatures(selectedRobotId);
  const cands = await Promise.all(
    matchedCandidates().map(async (c) => ({ ...c, similarity: Math.max(0, (cosine(target, await imageFeatures(c.robot.id)) + 1) / 2) })),
  );
  return cands.sort((a, b) => b.similarity - a.similarity).slice(0, k);
}

/** Process 9 [tool_3 match]: target_profile_1 + perceptual_factors_1 + image_ratings_1 → profile candidates. */
export function matchByProfile(profile: number[], factors: PerceptualFactors, k = 5): Candidate[] {
  const kf = factors.names.length;
  if (profile.length !== kf) throw new Error(`profile must have ${kf} values`);
  return matchedCandidates()
    .filter((c) => factors.robotScores[c.robot.id])
    .map((c) => {
      const s = factors.robotScores[c.robot.id];
      const d = Math.sqrt(s.reduce((acc, x, i) => acc + (x - profile[i]) ** 2, 0) / kf);
      return { ...c, similarity: 1 / (1 + d) };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}
