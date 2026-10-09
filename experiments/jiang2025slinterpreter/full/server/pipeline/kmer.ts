// [tool_1 extract]: gene_sequences_1* -> sequence_features_1* (k-mer frequency vectors)
export function kmerVocabulary(k: number): string[] {
  let out = [''];
  for (let i = 0; i < k; i++) out = out.flatMap((p) => ['A', 'C', 'G', 'T'].map((c) => p + c));
  return out;
}

export function extractSequenceFeatures(sequences: Record<string, string>, k = 3): Record<string, number[]> {
  const vocab = kmerVocabulary(k);
  const pos = new Map(vocab.map((v, i) => [v, i]));
  const out: Record<string, number[]> = {};
  for (const [gene, seq] of Object.entries(sequences)) {
    const counts = new Array(vocab.length).fill(0);
    let total = 0;
    const s = seq.toUpperCase();
    for (let i = 0; i + k <= s.length; i++) {
      const j = pos.get(s.slice(i, i + k));
      if (j !== undefined) {
        counts[j]++;
        total++;
      }
    }
    out[gene] = counts.map((c) => (total ? c / total : 0));
  }
  return out;
}
