// tool_3: deterministic grouping (assign) and ranking (rank).

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dist2 = (a, b) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);

/** k-means with k-means++ init and a fixed seed. */
function kmeans(vectors, k, seed = 7) {
  const n = vectors.length;
  if (!n) return { assignments: [], centroids: [] };
  k = Math.max(1, Math.min(k, n));
  const rnd = mulberry32(seed);
  const centroids = [vectors[Math.floor(rnd() * n)].slice()];
  while (centroids.length < k) {
    const d = vectors.map((v) => Math.min(...centroids.map((c) => dist2(v, c))));
    const total = d.reduce((a, b) => a + b, 0);
    if (total === 0) break;
    let r = rnd() * total, i = 0;
    while (r > d[i] && i < n - 1) { r -= d[i]; i++; }
    centroids.push(vectors[i].slice());
  }
  let assignments = new Array(n).fill(0);
  for (let it = 0; it < 100; it++) {
    const next = vectors.map((v) => {
      let best = 0, bd = Infinity;
      centroids.forEach((c, j) => { const dd = dist2(v, c); if (dd < bd) { bd = dd; best = j; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assignments[i]);
    assignments = next;
    centroids.forEach((c, j) => {
      const members = vectors.filter((_, i) => assignments[i] === j);
      if (members.length) for (let d = 0; d < c.length; d++) c[d] = members.reduce((s, m) => s + m[d], 0) / members.length;
    });
    if (!changed && it > 0) break;
  }
  return { assignments, centroids };
}

/** tool_3 assign (process 8): review_embeddings* -> semantic_groups* */
function semanticGroups({ embeddings, axes }) {
  const k = Math.max(2, Math.min(8, Math.round(Math.sqrt(embeddings.length / 2))));
  const { assignments, centroids } = kmeans(embeddings.map((e) => e.vector), k);
  const labels = centroids.map((c) => {
    const top = c.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).filter(([v]) => v >= 0.3).slice(0, 2);
    return top.length ? top.map(([, i]) => axes[i]).join(' + ') : 'Low on all axes';
  });
  // disambiguate equal labels
  const seen = {};
  const unique = labels.map((l) => { seen[l] = (seen[l] || 0) + 1; return seen[l] > 1 ? `${l} (${seen[l]})` : l; });
  return embeddings.map((e, i) => ({ reviewId: e.reviewId, groupId: `g${assignments[i]}`, groupLabel: unique[assignments[i]] }));
}

/** tool_3 assign (process 10): pattern_matches* -> pattern_groups* */
function groupByPatterns({ matches, patterns, codes, mode }) {
  const byId = new Map(patterns.map((p) => [p.id, p]));
  const codeName = Object.fromEntries(codes.map((c) => [c.id, c.name]));
  return matches.map(({ reviewId, patternIds }) => {
    const ps = patternIds.map((id) => byId.get(id)).filter(Boolean);
    let groupLabel = 'No pattern matches';
    if (ps.length) {
      if (mode === 'by_pattern') {
        const best = ps.sort((a, b) => b.f1 - a.f1 || b.precision - a.precision)[0];
        groupLabel = `${best.pattern}  (${codeName[best.codeId] || '?'})`;
      } else if (mode === 'by_code') {
        const cs = [...new Set(ps.map((p) => p.codeId))];
        groupLabel = cs.length === 1 ? codeName[cs[0]] || '?' : `Several codes: ${cs.map((c) => codeName[c]).join(', ')}`;
      } else if (mode === 'by_match_count') {
        groupLabel = ps.length >= 5 ? '5+ patterns match' : `${ps.length} pattern${ps.length > 1 ? 's' : ''} match`;
      } else throw new Error(`Unknown pattern group mode "${mode}"`);
    }
    return { reviewId, groupLabel, patternIds };
  });
}

const RANKING_STRATEGIES = ['confidence', 'uncertainty', 'disagreement', 'unlabelled_first', 'original'];

/** tool_3 rank (process 11): reviews + code_predictions* + ranking_strategy -> ranked_reviews */
function rankReviews({ reviews, predictions, annotations = [], strategy }) {
  if (!RANKING_STRATEGIES.includes(strategy)) throw new Error(`Unknown ranking strategy "${strategy}"`);
  const best = new Map();
  for (const p of predictions) if (!best.has(p.reviewId) || best.get(p.reviewId).score < p.score) best.set(p.reviewId, p);
  const labelled = new Map();
  for (const a of annotations) if (a.polarity > 0) {
    if (!labelled.has(a.reviewId)) labelled.set(a.reviewId, new Set());
    labelled.get(a.reviewId).add(a.codeId);
  }
  const rows = reviews.map((r, i) => {
    const b = best.get(r.id);
    const score = b ? b.score : 0;
    let key;
    switch (strategy) {
      case 'confidence': key = -score; break;
      case 'uncertainty': key = b ? Math.abs(score - 0.5) : 1; break;
      case 'disagreement': {
        const mine = labelled.get(r.id);
        const predicted = new Set(predictions.filter((p) => p.reviewId === r.id && p.score >= 0.5).map((p) => p.codeId));
        const dis = mine ? [...mine].filter((c) => !predicted.has(c)).length + [...predicted].filter((c) => !mine.has(c)).length : 0;
        key = -dis;
        break;
      }
      case 'unlabelled_first': key = (labelled.has(r.id) ? 1 : 0) - score / 2; break;
      default: key = i;
    }
    return { reviewId: r.id, key, topCode: b ? b.codeName : null, topScore: score, original: i };
  });
  rows.sort((a, b) => a.key - b.key || a.original - b.original);
  return rows.map((r, rank) => ({ rank: rank + 1, reviewId: r.reviewId, topCode: r.topCode, topScore: r.topScore }));
}

module.exports = { kmeans, semanticGroups, groupByPatterns, rankReviews, RANKING_STRATEGIES };
