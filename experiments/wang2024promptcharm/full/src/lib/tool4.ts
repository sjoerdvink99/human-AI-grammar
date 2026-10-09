// tool_4 match (process 6): tokens with similar contributions to the generated image.
// Stand-in for neuron activation analysis: cosine similarity between the tokens' attention maps.

export function mapCosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function tool4RelatedTokens(maps: number[][], hovered: number, k = 3, threshold = 0.7): number[] {
  const target = maps[hovered];
  if (!target) return [];
  return maps
    .map((m, i) => ({ i, s: i === hovered ? -1 : mapCosine(target, m) }))
    .filter((x) => x.s >= threshold)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.i);
}
