export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function normalize(v: number[]): number[] {
  const n = Math.sqrt(dot(v, v)) || 1;
  return v.map((x) => x / n);
}

export function cosine(a: number[], b: number[]): number {
  const na = Math.sqrt(dot(a, a)) || 1;
  const nb = Math.sqrt(dot(b, b)) || 1;
  return dot(a, b) / (na * nb);
}

/** tool_2 match: cosine-similarity retrieval of the top-k items. */
export function topK<T>(query: number[], items: T[], vectors: number[][], k: number): { item: T; score: number }[] {
  return vectors
    .map((v, i) => ({ item: items[i], score: cosine(query, v) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
