// tool_3 = multi-channel friend recommendation pipeline.
//   [tool_3 match]   selected_player -> candidate_pools*      (retrieval per preference channel)
//   [tool_3 select]  candidate_pools* + ratio_settings -> sampled_pools*
//   [tool_3 compose] sampled_pools* -> fused_candidates
//   [tool_3 select]  candidate_scores -> recommendations     (top-K)
//   [tool_3 execute] player_group + propagated_ratios -> group_recommendations
import { CHANNELS } from './tool1_extract.js';
import { distSim, mulberry32, hashSeed, round, clamp } from '../util.js';

export const TIERS = ['high', 'mid', 'low'];
export const TIER_RANKS = { high: 20, mid: 60 }; // rank < 20 -> high, < 60 -> mid, rest -> low

export function defaultRatios() {
  return {
    fusion: { social: 0.25, gameplay: 0.25, avatar: 0.25, baseline: 0.25 },
    tiers: Object.fromEntries(CHANNELS.map((c) => [c, { high: 0.6, mid: 0.3, low: 0.1 }])),
    total: 40,
    topK: 10,
  };
}

function normalizeObj(obj, keys) {
  const vals = keys.map((k) => clamp(Number(obj?.[k]) || 0, 0, 1));
  const s = vals.reduce((a, b) => a + b, 0);
  return Object.fromEntries(keys.map((k, i) => [k, s > 0 ? round(vals[i] / s) : round(1 / keys.length)]));
}

/** Validates and normalizes ratio_settings (fusion and tier proportions each sum to 1). */
export function validateRatios(r) {
  const d = defaultRatios();
  return {
    fusion: normalizeObj(r?.fusion ?? d.fusion, CHANNELS),
    tiers: Object.fromEntries(CHANNELS.map((c) => [c, normalizeObj(r?.tiers?.[c] ?? d.tiers[c], TIERS)])),
    total: clamp(Math.round(Number(r?.total) || d.total), 10, 80),
    topK: clamp(Math.round(Number(r?.topK) || d.topK), 3, 20),
  };
}

export function channelSims(a, b) {
  return Object.fromEntries(CHANNELS.map((c) => [c, round(distSim(a.channels[c], b.channels[c]))]));
}

export function overallSim(a, b) {
  const s = channelSims(a, b);
  return CHANNELS.reduce((acc, c) => acc + s[c], 0) / CHANNELS.length;
}

/** [tool_3 match] Retrieve candidates through each of the four preference channels. Existing friends are excluded. */
export function matchCandidates(ctx, playerId) {
  const { byId, prefs, adjacency } = ctx;
  const me = byId.get(playerId);
  if (!me) throw new Error(`unknown player ${playerId}`);
  const friends = new Set(Object.keys(adjacency[playerId] || {}));
  const others = prefs.filter((p) => p.id !== playerId && !friends.has(p.id));
  return CHANNELS.map((channel) => {
    const ranked = others
      .map((p) => ({ id: p.id, similarity: round(distSim(me.channels[channel], p.channels[channel])) }))
      .sort((a, b) => b.similarity - a.similarity)
      .map((c, rank) => ({ ...c, rank, tier: rank < TIER_RANKS.high ? 'high' : rank < TIER_RANKS.mid ? 'mid' : 'low' }));
    return { channel, candidates: ranked };
  });
}

/** [tool_3 select] Sample from each channel pool by fusion weight × within-channel tier proportions. */
export function sampleChannels(candidatePools, ratios, seedKey = '') {
  const rng = mulberry32(hashSeed(seedKey + JSON.stringify(ratios)));
  return candidatePools.map(({ channel, candidates }) => {
    const n = Math.round(ratios.fusion[channel] * ratios.total);
    const taken = [];
    for (const tier of TIERS) {
      const want = Math.round(n * ratios.tiers[channel][tier]);
      const inTier = candidates.filter((c) => c.tier === tier);
      let chosen;
      if (tier === 'high') chosen = inTier.slice(0, want);
      else {
        const shuffled = [...inTier];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        chosen = shuffled.slice(0, want);
      }
      taken.push(...chosen);
    }
    return { channel, candidates: taken };
  });
}

/** [tool_3 compose] Merge sampled pools into one de-duplicated candidate set with source channels. */
export function fuseCandidates(ctx, playerId, sampledPools) {
  const me = ctx.byId.get(playerId);
  const merged = new Map();
  for (const { channel, candidates } of sampledPools) {
    for (const c of candidates) {
      if (!merged.has(c.id)) merged.set(c.id, { id: c.id, sources: [], sims: channelSims(me, ctx.byId.get(c.id)) });
      merged.get(c.id).sources.push({ channel, tier: c.tier, rank: c.rank });
    }
  }
  return [...merged.values()];
}

/** [tool_3 select] Top-K by ranking score. */
export function selectTop(fusedCandidates, candidateScores, topK) {
  const score = new Map(candidateScores.map((s) => [s.id, s]));
  return fusedCandidates
    .map((c) => ({ ...c, score: score.get(c.id)?.score ?? 0, reason: score.get(c.id)?.reason ?? '' }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

/** The pipeline's built-in pre-ranker (used for batch group execution, where calling the ranking model per player is too slow). */
export function preRankScores(fusedCandidates, ratios) {
  return fusedCandidates.map((c) => ({
    id: c.id,
    score: round(CHANNELS.reduce((a, ch) => a + ratios.fusion[ch] * c.sims[ch], 0) + 0.02 * c.sources.length),
  }));
}

/** [tool_3 execute] Run the full pipeline for every player in the group with their (reference or propagated) ratios. */
export function executeGroup(ctx, ratiosByPlayer) {
  return Object.entries(ratiosByPlayer).map(([playerId, ratios]) => {
    const pools = matchCandidates(ctx, playerId);
    const sampled = sampleChannels(pools, ratios, playerId);
    const fused = fuseCandidates(ctx, playerId, sampled);
    const recs = selectTop(fused, preRankScores(fused, ratios), ratios.topK);
    return { playerId, recommendations: recs };
  });
}
