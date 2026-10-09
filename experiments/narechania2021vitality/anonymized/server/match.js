// tool_6 match: nearest-neighbour matching by cosine similarity.

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Rank all rows by similarity to a vector; excludeIndex skips the seed itself. */
export function rank(vectors, v, excludeIndex = -1) {
  return vectors.map((u, i) => ({ index: i, sim: cosine(u, v) }))
    .filter(r => r.index !== excludeIndex)
    .sort((a, b) => b.sim - a.sim);
}

/**
 * Process 3: seeds (r17) + request r18 {k} over r5 and r6 -> r19 records + r20 similarities.
 * For each seed, the union of its top-k neighbours in Space A and Space B, with rank and similarity in both.
 */
export function tool6MatchNeighbours({ ids, r5, r6, seedIds, k }) {
  const out = [];
  for (const seedId of seedIds) {
    const s = ids.indexOf(seedId);
    if (s < 0) continue;
    const rankA = rank(r5, r5[s], s), rankB = rank(r6, r6[s], s);
    const posA = new Map(rankA.map((r, i) => [r.index, i + 1]));
    const posB = new Map(rankB.map((r, i) => [r.index, i + 1]));
    const union = new Set([...rankA.slice(0, k), ...rankB.slice(0, k)].map(r => r.index));
    for (const j of union) {
      const rA = posA.get(j), rB = posB.get(j);
      out.push({
        seed: seedId, neighbor: ids[j],
        rankA: rA, rankB: rB,
        simA: cosine(r5[s], r5[j]), simB: cosine(r6[s], r6[j]),
        inA: rA <= k, inB: rB <= k,
      });
    }
  }
  return out;
}

/** Process 4: query vector r24 vs r5 -> r25 records + r26 similarities. */
export function tool6MatchQuery({ ids, r5, r24, k }) {
  return rank(r5, r24).slice(0, k).map((r, i) => ({ id: ids[r.index], rank: i + 1, sim: r.sim }));
}
