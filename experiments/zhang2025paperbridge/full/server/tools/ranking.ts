// tool_2 evaluate + tool_2 select: deterministic scoring and ranking of candidate perspectives.
import type { CandidateScore, Perspective, ScoredPerspective } from "../../shared/types.ts";
import { cosine, normalize, vec, type Embeddings } from "./embed.ts";

export const clusterText = (c: { theme: string; description: string }) => `${c.theme}: ${c.description}`;

/** All texts of a candidate set that need an embedding. */
export function textsToEmbed(candidates: Perspective[], selectedPaperIds: string[], titles: Record<string, string>): string[] {
  const texts = selectedPaperIds.map((id) => titles[id]).filter(Boolean);
  for (const p of candidates) {
    texts.push(p.contribution);
    for (const c of p.clusters) texts.push(clusterText(c));
  }
  return texts;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** tool_2 evaluate: scores_1 for each candidate. */
export function scoreCandidate(p: Perspective, selectedPaperIds: string[], emb: Embeddings): CandidateScore {
  const counts = new Map<string, number>();
  for (const c of p.clusters) for (const id of c.paperIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const coverage = selectedPaperIds.length
    ? selectedPaperIds.filter((id) => counts.get(id) === 1).length / selectedPaperIds.length
    : 0;

  const themeVecs = p.clusters.map((c) => vec(emb, clusterText(c)));
  const sims: number[] = [];
  p.clusters.forEach((c, i) => {
    for (const id of c.paperIds) {
      const t = p.paperTitles[id];
      if (t) sims.push(cosine(vec(emb, t), themeVecs[i]));
    }
  });
  const coherence = clamp01(mean(sims));

  const pair: number[] = [];
  for (let i = 0; i < themeVecs.length; i++)
    for (let j = i + 1; j < themeVecs.length; j++) pair.push(cosine(themeVecs[i], themeVecs[j]));
  const distinctiveness = clamp01(1 - mean(pair));

  const centroid = normalize(themeVecs.reduce((acc, v) => acc.map((x, k) => x + v[k]), new Array(themeVecs[0]?.length ?? 0).fill(0)));
  const grounding = clamp01(cosine(vec(emb, p.contribution), centroid));

  const total = 0.3 * coverage + 0.3 * coherence + 0.2 * distinctiveness + 0.2 * grounding;
  return { coverage, coherence, distinctiveness, grounding, total };
}

export function scoreCandidates(candidates: Perspective[], selectedPaperIds: string[], emb: Embeddings): ScoredPerspective[] {
  return candidates.map((perspective) => ({ perspective, score: scoreCandidate(perspective, selectedPaperIds, emb) }));
}

/** tool_2 select: pick the k best candidates, using maximal marginal relevance to keep them diverse. */
export function selectSparks(scored: ScoredPerspective[], emb: Embeddings, k = 4, lambda = 0.7): ScoredPerspective[] {
  const pool = [...scored].sort((a, b) => b.score.total - a.score.total);
  const chosen: ScoredPerspective[] = [];
  const cv = (s: ScoredPerspective) => vec(emb, s.perspective.contribution);
  while (chosen.length < k && pool.length) {
    let best = 0;
    let bestVal = -Infinity;
    pool.forEach((s, i) => {
      const redundancy = chosen.length ? Math.max(...chosen.map((c) => cosine(cv(s), cv(c)))) : 0;
      const val = lambda * s.score.total - (1 - lambda) * redundancy;
      if (val > bestVal) {
        bestVal = val;
        best = i;
      }
    });
    chosen.push(pool.splice(best, 1)[0]);
  }
  return chosen;
}
