// tool_1 select — deterministic diverse-subset selection (farthest-point sampling on cosine distance).
// Used twice in the design: description_embeddings → visual_descriptions, image_candidates → reference_images.

export function cosineDistance(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 1;
  return 1 - dot / Math.sqrt(na * nb);
}

/** Returns indices of k items, starting from the first, each next one maximising its minimum distance to those chosen. */
export function farthestPointSelect(vectors: number[][], k: number): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  const chosen = [0];
  const minDist = vectors.map((v) => cosineDistance(v, vectors[0]));
  while (chosen.length < Math.min(k, n)) {
    let best = -1, bestD = -1;
    for (let i = 0; i < n; i++) {
      if (chosen.includes(i)) continue;
      if (minDist[i] > bestD) { bestD = minDist[i]; best = i; }
    }
    chosen.push(best);
    for (let i = 0; i < n; i++) minDist[i] = Math.min(minDist[i], cosineDistance(vectors[i], vectors[best]));
  }
  return chosen;
}

/** description_candidates + description_embeddings → visual_descriptions */
export function tool1SelectDiverse<T>(items: T[], vectors: number[][], k: number): T[] {
  return farthestPointSelect(vectors, k).map((i) => items[i]);
}

/** Pixel variance of a feature vector; near-zero means a blank / failed render. */
export function variance(v: number[]): number {
  if (v.length === 0) return 0;
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length;
}

/** image_candidates (+ their pixel features) → reference_images: drop blank renders, then keep a diverse subset. */
export function tool1SelectImages<T>(items: T[], features: (number[] | null)[], k: number): T[] {
  const ok = items.map((it, i) => ({ it, f: features[i] })).filter((x): x is { it: T; f: number[] } => !!x.f && variance(x.f) > 1e-4);
  // centre features so distance reflects differences, not shared white background
  const dim = ok[0]?.f.length ?? 0;
  const mean = Array.from({ length: dim }, (_, d) => ok.reduce((s, x) => s + x.f[d], 0) / ok.length);
  const centred = ok.map((x) => x.f.map((v, d) => v - mean[d]));
  return farthestPointSelect(centred, k).map((i) => ok[i].it);
}
