// tool_4 (text embedding) and tool_5 (dimensionality reduction), both local and deterministic.
import { tokenize } from './tools.js';

const DIM = 256;
const STOP = new Set('the a an to of and or in on for is are be you your i me my it this that with as at by how what can do'.split(' '));

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** [tool_4 translate]  adversarial_prompts -> prompt_embeddings (hashed TF-IDF of words and bigrams). */
export function embed(texts: string[]): number[][] {
  const docs = texts.map((t) => {
    const w = tokenize(t.toLowerCase()).filter((x) => /\p{L}/u.test(x) && !STOP.has(x));
    return [...w, ...w.slice(1).map((x, i) => `${w[i]}_${x}`)];
  });
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  return docs.map((d) => {
    const v = new Array(DIM).fill(0);
    for (const t of d) {
      const h = hash(t);
      v[h % DIM] += (h & 0x80000000 ? -1 : 1) * Math.log((1 + docs.length) / (1 + (df.get(t) ?? 0)) + 1);
    }
    const n = Math.hypot(...v) || 1;
    return v.map((x) => x / n);
  });
}

/** [tool_5 translate]  prompt_embeddings -> projected_prompts (PCA to 2D via power iteration). */
export function pca2d(X: number[][]): [number, number][] {
  if (X.length === 0) return [];
  const d = X[0].length;
  const mean = new Array(d).fill(0);
  for (const x of X) for (let j = 0; j < d; j++) mean[j] += x[j] / X.length;
  const C = X.map((x) => x.map((v, j) => v - mean[j]));
  const comps: number[][] = [];
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: d }, (_, j) => Math.sin(j * 12.9898 + k * 78.233));
    for (let it = 0; it < 100; it++) {
      // v <- C^T C v, orthogonalised against earlier components
      const Cv = C.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
      const nv = new Array(d).fill(0);
      C.forEach((r, i) => r.forEach((x, j) => (nv[j] += x * Cv[i])));
      for (const c of comps) {
        const dot = nv.reduce((s, x, j) => s + x * c[j], 0);
        for (let j = 0; j < d; j++) nv[j] -= dot * c[j];
      }
      const n = Math.hypot(...nv) || 1;
      v = nv.map((x) => x / n);
    }
    comps.push(v);
  }
  return C.map((r) => [0, 1].map((k) => r.reduce((s, x, j) => s + x * comps[k][j], 0)) as [number, number]);
}
