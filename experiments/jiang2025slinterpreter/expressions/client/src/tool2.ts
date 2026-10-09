// tool_2 select / translate steps of process 2 that run on data already on the client.
import type { Prediction } from "../../shared/types.ts";

export const novelTop = (predictions: Prediction[], n: number) => predictions.filter((p) => !p.known).slice(0, n);

/** [tool_2 translate] predictions → overview: predicted pairs per disease among the top-N novel predictions. */
export function overviewByDisease(predictions: Prediction[], n: number) {
  const top = novelTop(predictions, n);
  const m = new Map<string, { disease: string; count: number; heldOut: number; meanScore: number }>();
  for (const p of top)
    for (const d of p.diseases) {
      const r = m.get(d) ?? { disease: d, count: 0, heldOut: 0, meanScore: 0 };
      r.count++;
      r.heldOut += p.heldOut ? 1 : 0;
      r.meanScore += p.score;
      m.set(d, r);
    }
  return [...m.values()].map((r) => ({ ...r, meanScore: r.meanScore / r.count })).sort((a, b) => b.count - a.count);
}

/** [tool_2 select] disease → disease_overview: genes ranked by predicted partners in that disease. */
export function selectDisease(predictions: Prediction[], disease: string, n: number) {
  const top = novelTop(predictions, n).filter((p) => p.diseases.includes(disease));
  const m = new Map<string, { gene: string; partners: number; maxScore: number }>();
  for (const p of top)
    for (const g of [p.geneA, p.geneB]) {
      const r = m.get(g) ?? { gene: g, partners: 0, maxScore: 0 };
      r.partners++;
      r.maxScore = Math.max(r.maxScore, p.score);
      m.set(g, r);
    }
  return [...m.values()].sort((a, b) => b.partners - a.partners || b.maxScore - a.maxScore);
}

/** [tool_2 select] primary_gene → partner_table: every scored partner of the gene (disease pairs first). */
export function partnersFor(predictions: Prediction[], gene: string, disease: string | null) {
  return predictions
    .filter((p) => p.geneA === gene || p.geneB === gene)
    .map((p) => ({
      partner: p.geneA === gene ? p.geneB : p.geneA,
      score: p.score,
      rank: p.rank,
      known: p.known,
      heldOut: p.heldOut,
      inDisease: disease ? p.diseases.includes(disease) : true,
    }))
    .sort((a, b) => Number(b.inDisease) - Number(a.inDisease) || b.score - a.score);
}
