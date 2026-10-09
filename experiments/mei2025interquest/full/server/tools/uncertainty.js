// tool_2 — entropy-based uncertainty scoring and target selection.

/** Binary entropy in bits; 1 at p = 0.5, 0 at p ∈ {0, 1}. */
export function binaryEntropy(p) {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, Number(p)));
  return -(q * Math.log2(q) + (1 - q) * Math.log2(1 - q));
}

/**
 * tool_2 evaluate: one entropy score per question candidate.
 * Content uncertainty = H(stored confidence); scope uncertainty = H(applicability to this task).
 * The total (0–2 bits) is what is compared; the parts are kept for display.
 */
export function scoreCandidates(candidates, knowledge) {
  const byId = new Map(knowledge.map((k) => [k.id, k]));
  return candidates
    .filter((c) => byId.has(c.knowledgeId))
    .map((c) => {
      const k = byId.get(c.knowledgeId);
      const content = binaryEntropy(k.confidence);
      const scope = binaryEntropy(c.applicability);
      return { knowledgeId: c.knowledgeId, content, scope, total: content + scope };
    });
}

/** tool_2 select: the candidate with the highest entropy (ties → first). */
export function selectTarget(candidates, scores) {
  if (!scores.length) return null;
  const best = scores.reduce((a, b) => (b.total > a.total ? b : a));
  const candidate = candidates.find((c) => c.knowledgeId === best.knowledgeId);
  return { ...candidate, entropy: best };
}
