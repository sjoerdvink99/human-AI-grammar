// tool_4 = recommendation metric computation.
//   [tool_4 evaluate]: recommendations -> sd_metrics ; group_recommendations -> group_metrics
import { CHANNELS } from './tool1_extract.js';
import { overallSim } from './tool3_pipeline.js';
import { mean, round } from '../util.js';

/** sd_metrics: similarity of the recommendations to the player, and diversity among them. */
export function computeSdMetrics(ctx, playerId, recommendations) {
  const me = ctx.byId.get(playerId);
  const recs = recommendations.map((r) => ctx.byId.get(r.id));
  const similarity = mean(recs.map((r) => overallSim(me, r)));
  const pair = [];
  for (let i = 0; i < recs.length; i++) for (let j = i + 1; j < recs.length; j++) pair.push(1 - overallSim(recs[i], recs[j]));
  const perChannelSimilarity = Object.fromEntries(
    CHANNELS.map((c) => [c, round(mean(recommendations.map((r) => r.sims?.[c] ?? 0)))]),
  );
  // channel coverage: normalized entropy of the channels the recommendations came from
  const counts = Object.fromEntries(CHANNELS.map((c) => [c, 0]));
  for (const r of recommendations) for (const s of r.sources || []) counts[s.channel] += 1;
  const tot = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
  const entropy = -Object.values(counts).reduce((a, n) => (n ? a + (n / tot) * Math.log(n / tot) : a), 0);
  const tierCounts = { high: 0, mid: 0, low: 0 };
  for (const r of recommendations) for (const s of r.sources || []) tierCounts[s.tier] += 1;
  const regions = new Set(recs.map((r) => r.region)).size;
  return {
    similarity: round(similarity),
    diversity: round(mean(pair)),
    channelCoverage: round(entropy / Math.log(CHANNELS.length)),
    novelty: round((tierCounts.mid + tierCounts.low) / (tot || 1)),
    regionSpread: regions,
    perChannelSimilarity,
    channelCounts: counts,
  };
}

/** group_metrics: cohort-level similarity and diversity. */
export function computeGroupMetrics(ctx, groupRecommendations) {
  const perPlayer = groupRecommendations.map((g) => ({ playerId: g.playerId, ...computeSdMetrics(ctx, g.playerId, g.recommendations) }));
  return {
    meanSimilarity: round(mean(perPlayer.map((p) => p.similarity))),
    meanDiversity: round(mean(perPlayer.map((p) => p.diversity))),
    meanCoverage: round(mean(perPlayer.map((p) => p.channelCoverage))),
    perPlayer: perPlayer.map(({ playerId, similarity, diversity, channelCoverage }) => ({ playerId, similarity, diversity, channelCoverage })),
  };
}
