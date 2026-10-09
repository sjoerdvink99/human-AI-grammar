// tool_6 match: rank corpus papers by cosine similarity to a query vector.

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function centroid(vectors) {
  const dim = vectors[0].length;
  const c = new Array(dim).fill(0);
  for (const v of vectors) for (let i = 0; i < dim; i++) c[i] += v[i] / vectors.length;
  return c;
}

/**
 * @param {Array<{id:string}>} corpus
 * @param {(p:any)=>number[]} vectorOf
 * @param {number[]} query
 * @param {{k:number, exclude?:Set<string>}} opts
 * @returns {Array<{paper:any, score:number}>}  similar_papers + similarity_scores
 */
export function matchByVectors(corpus, vectorOf, query, { k, exclude = new Set() }) {
  return corpus
    .filter(p => !exclude.has(p.id))
    .map(p => ({ paper: p, score: cosine(query, vectorOf(p)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
