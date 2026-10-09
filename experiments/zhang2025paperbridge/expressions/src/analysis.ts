// tool_2: deterministic scoring and selection over candidate embeddings.

export function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** tool_2 evaluate: scores_1 — distinctiveness = mean cosine distance to every other candidate. */
export function scoreCandidates(embeddings: number[][]): number[] {
  const n = embeddings.length;
  return embeddings.map((e, i) => {
    if (n < 2) return 0;
    let sum = 0;
    for (let j = 0; j < n; j++) if (j !== i) sum += 1 - cosine(e, embeddings[j]);
    return sum / (n - 1);
  });
}

/**
 * tool_2 select: sparks_1 — greedy max-min diversity. Start from the most distinctive
 * candidate, then repeatedly add the candidate farthest from those already chosen.
 */
export function selectSparks(embeddings: number[][], scores: number[], k = 3): number[] {
  const n = embeddings.length;
  if (n === 0) return [];
  const chosen = [scores.indexOf(Math.max(...scores))];
  while (chosen.length < Math.min(k, n)) {
    let best = -1,
      bestD = -Infinity;
    for (let i = 0; i < n; i++) {
      if (chosen.includes(i)) continue;
      const d = Math.min(...chosen.map((c) => 1 - cosine(embeddings[i], embeddings[c])));
      if (d > bestD || (d === bestD && scores[i] > scores[best])) {
        bestD = d;
        best = i;
      }
    }
    chosen.push(best);
  }
  return chosen;
}
