// [tool_1 extract]: gene_sequences_1* (formal) -> sequence_features_1* (numeric)
// Amino-acid composition (20), log length, mean Kyte–Doolittle hydrophobicity, net charge per residue.

const AMINO = "ACDEFGHIKLMNPQRSTVWY";
const KD: Record<string, number> = {
  A: 1.8, C: 2.5, D: -3.5, E: -3.5, F: 2.8, G: -0.4, H: -3.2, I: 4.5, K: -3.9, L: 3.8,
  M: 1.9, N: -3.5, P: -1.6, Q: -3.5, R: -4.5, S: -0.8, T: -0.7, V: 4.2, W: -0.9, Y: -1.3,
};

export const SEQUENCE_FEATURE_NAMES = [...AMINO.split("").map((a) => `frac_${a}`), "log_length", "hydrophobicity", "net_charge"];

export function extractSequenceFeatures(sequence: string): number[] {
  const seq = sequence.toUpperCase().replace(/[^A-Z]/g, "");
  const counts = new Map<string, number>();
  for (const c of seq) counts.set(c, (counts.get(c) ?? 0) + 1);
  const n = Math.max(1, seq.length);
  const comp = AMINO.split("").map((a) => (counts.get(a) ?? 0) / n);
  let hyd = 0;
  for (const c of seq) hyd += KD[c] ?? 0;
  const charge = ((counts.get("K") ?? 0) + (counts.get("R") ?? 0) - (counts.get("D") ?? 0) - (counts.get("E") ?? 0)) / n;
  return [...comp, Math.log(n), hyd / n, charge];
}
