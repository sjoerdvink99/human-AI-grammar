// tool_3 (candidate pools, sampling, fusion, top-K, execute), model_3 evaluate, tool_4 evaluate.
import {
  POOLS,
  STYLE_AXES,
  SOCIAL_AXES,
  type Attire,
  type CandidateRow,
  type PipelineResult,
  type PlayerPreference,
  type PoolName,
  type RatioSettings,
  type ScoredRow,
  type SdMetrics,
  type TuningRound,
} from "../shared/types.ts";
import { callModel } from "./model.ts";

export interface Context {
  attire: Attire[];
  pipeline: PipelineResult;
  popularity: Record<string, number>; // 0..1
  meanEmbedding: number[];
}

export function buildContext(attire: Attire[], pipeline: PipelineResult): Context {
  const counts: Record<string, number> = Object.fromEntries(attire.map((a) => [a.id, 0]));
  for (const p of pipeline.player_preferences) for (const id of p.owned) counts[id] += 1;
  const max = Math.max(1, ...Object.values(counts));
  const popularity = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / max]));
  const embs = Object.values(pipeline.avatar_embeddings);
  const meanEmbedding = STYLE_AXES.map((_, i) => embs.reduce((s, e) => s + e[i], 0) / embs.length);
  return { attire, pipeline, popularity, meanEmbedding };
}

/** cosine similarity of mean-centred vectors, mapped to [0,1] */
export function styleSim(ctx: Context, a: number[], b: number[]): number {
  const ca = a.map((v, i) => v - ctx.meanEmbedding[i]);
  const cb = b.map((v, i) => v - ctx.meanEmbedding[i]);
  const dot = ca.reduce((s, v, i) => s + v * cb[i], 0);
  const n = Math.hypot(...ca) * Math.hypot(...cb);
  return n === 0 ? 0.5 : (dot / n + 1) / 2;
}

const player = (ctx: Context, id: string) => {
  const p = ctx.pipeline.player_preferences.find((x) => x.player_id === id);
  if (!p) throw new Error(`unknown player ${id}`);
  return p;
};

/** [tool_3 match] selected_player → candidate_pools* */
export function matchPools(ctx: Context, playerId: string, poolSize: number): Record<PoolName, CandidateRow[]> {
  const p = player(ctx, playerId);
  const owned = new Set(p.owned);
  const avail = ctx.attire.filter((a) => !owned.has(a.id));
  const emb = ctx.pipeline.avatar_embeddings;

  const style = avail.map((a) => ({ attire_id: a.id, pool: "style" as const, base: styleSim(ctx, p.taste, emb[a.id]) }));

  const graph = ctx.pipeline.social_graphs.find((g) => g.player_id === playerId)!;
  const tieWeight: Record<string, number> = {};
  for (const l of graph.links) {
    if (l.source === playerId) tieWeight[l.target] = l.weight;
    if (l.target === playerId) tieWeight[l.source] = l.weight;
  }
  const friendScore: Record<string, number> = {};
  for (const [f, w] of Object.entries(tieWeight)) for (const id of player(ctx, f).owned) friendScore[id] = (friendScore[id] ?? 0) + w;
  const maxF = Math.max(1, ...Object.values(friendScore));
  const social = avail
    .filter((a) => friendScore[a.id])
    .map((a) => ({ attire_id: a.id, pool: "social" as const, base: friendScore[a.id] / maxF }));

  const popular = avail.map((a) => ({ attire_id: a.id, pool: "popular" as const, base: ctx.popularity[a.id] }));
  const explore = avail.map((a) => ({
    attire_id: a.id,
    pool: "explore" as const,
    base: (1 - styleSim(ctx, p.taste, emb[a.id])) * 0.7 + ctx.popularity[a.id] * 0.3,
  }));

  const top = (rows: CandidateRow[]) =>
    rows
      .sort((a, b) => b.base - a.base)
      .slice(0, poolSize)
      .map((r) => ({ ...r, base: +r.base.toFixed(3) }));
  return { style: top(style), social: top(social), popular: top(popular), explore: top(explore) };
}

export function normalizeWeights(w: Record<PoolName, number>): Record<PoolName, number> {
  const clean = Object.fromEntries(POOLS.map((k) => [k, Math.max(0, Number(w?.[k]) || 0)])) as Record<PoolName, number>;
  const s = POOLS.reduce((a, k) => a + clean[k], 0);
  return Object.fromEntries(POOLS.map((k) => [k, s ? +(clean[k] / s).toFixed(3) : 0.25])) as Record<PoolName, number>;
}

/** [tool_3 select] candidate_pools* + ratio_settings → sampled_pools*  (2·K candidates split by the ratio) */
export function samplePools(pools: Record<PoolName, CandidateRow[]>, ratio: RatioSettings): Record<PoolName, CandidateRow[]> {
  const w = normalizeWeights(ratio.weights);
  const total = ratio.k * 2;
  // largest-remainder apportionment so counts sum to total
  const raw = POOLS.map((k) => w[k] * total);
  const counts = raw.map(Math.floor);
  let rest = total - counts.reduce((a, b) => a + b, 0);
  raw
    .map((v, i) => ({ i, r: v - Math.floor(v) }))
    .sort((a, b) => b.r - a.r)
    .forEach(({ i }) => {
      if (rest > 0 && w[POOLS[i]] > 0) (counts[i]++, rest--);
    });
  // Pools overlap, so each pool takes its next-best items not already taken by another pool;
  // this keeps every pool's share of unique candidates equal to its ratio.
  const taken = new Set<string>();
  const out = Object.fromEntries(POOLS.map((k) => [k, [] as CandidateRow[]])) as Record<PoolName, CandidateRow[]>;
  const order = POOLS.map((k, i) => ({ k, n: counts[i] })).sort((a, b) => a.n - b.n); // scarce pools pick first
  for (const { k, n } of order)
    for (const r of pools[k]) {
      if (out[k].length >= n) break;
      if (taken.has(r.attire_id)) continue;
      taken.add(r.attire_id);
      out[k].push(r);
    }
  return out;
}

/** [tool_3 compose] sampled_pools* → fused_candidates (dedupe, first pool wins) */
export function fusePools(sampled: Record<PoolName, CandidateRow[]>): CandidateRow[] {
  const seen = new Set<string>();
  const out: CandidateRow[] = [];
  for (const k of POOLS)
    for (const r of sampled[k]) {
      if (seen.has(r.attire_id)) continue;
      seen.add(r.attire_id);
      out.push(r);
    }
  return out;
}

function profile(ctx: Context, p: PlayerPreference) {
  const names = (ids: string[]) => ids.map((id) => ctx.attire.find((a) => a.id === id)).map((a) => `${a!.name} (${a!.category})`);
  return {
    player_id: p.player_id,
    level: p.level,
    activity: p.activity,
    spend: p.spend,
    attire_taste: Object.fromEntries(STYLE_AXES.map((a, i) => [a, p.taste[i]])),
    social_profile: Object.fromEntries(SOCIAL_AXES.map((a, i) => [a, p.social[i]])),
    category_share: p.category_share,
    owned: names(p.owned),
  };
}

/** [model_3 evaluate]~ selected_player + fused_candidates → candidate_scores */
export async function scoreCandidates(ctx: Context, playerId: string, fused: CandidateRow[]): Promise<ScoredRow[]> {
  if (!fused.length) return [];
  const p = player(ctx, playerId);
  const items = fused.map((r) => {
    const a = ctx.attire.find((x) => x.id === r.attire_id)!;
    return {
      id: a.id,
      name: a.name,
      category: a.category,
      price: a.price,
      style: Object.fromEntries(STYLE_AXES.map((ax, i) => [ax, ctx.pipeline.avatar_embeddings[a.id][i]])),
      popularity: +ctx.popularity[a.id].toFixed(2),
      source_pool: r.pool,
    };
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel<{ scores: { id: string; score: number; reason: string }[] }>({
      role: "model_3 evaluate",
      system: "You are a recommendation ranker for avatar attire in an online game. You output only JSON.",
      prompt: `Player profile:
${JSON.stringify(profile(ctx, p))}

Candidate attire items:
${JSON.stringify(items)}

Evaluate how likely this player is to buy each candidate. Consider fit with attire taste, gaps in their wardrobe by category, price relative to their spend, popularity and social influence. Return a score in [0,1] and a reason of at most 12 words for EVERY candidate.
Return JSON only: {"scores": [{"id": "...", "score": 0.0, "reason": "..."}]}`,
    }).catch((e) => {
      if (attempt === 1) throw e;
      return null;
    });
    if (!raw) continue;
    const byId = new Map((raw.scores ?? []).map((s) => [s.id, s]));
    if (fused.every((r) => typeof byId.get(r.attire_id)?.score === "number")) {
      return fused.map((r) => {
        const s = byId.get(r.attire_id)!;
        return { ...r, score: +Math.max(0, Math.min(1, s.score)).toFixed(3), reason: String(s.reason ?? "").slice(0, 120) };
      });
    }
    if (attempt === 1) throw new Error("model_3 evaluate: scores missing for some candidates");
  }
  throw new Error("model_3 evaluate failed");
}

/** deterministic scorer used by [tool_3 execute] for whole groups */
export function heuristicScores(ctx: Context, playerId: string, fused: CandidateRow[]): ScoredRow[] {
  const p = player(ctx, playerId);
  return fused.map((r) => ({
    ...r,
    score: +(0.5 * r.base + 0.5 * styleSim(ctx, p.taste, ctx.pipeline.avatar_embeddings[r.attire_id])).toFixed(3),
    reason: "heuristic: pool relevance + taste similarity",
  }));
}

/** [tool_3 select] candidate_scores → recommendations (top K) */
export function topK(scores: ScoredRow[], k: number): ScoredRow[] {
  return [...scores].sort((a, b) => b.score - a.score).slice(0, k);
}

/** [tool_4 evaluate] recommendations → sd_metrics */
export function sdMetrics(ctx: Context, playerId: string, recs: { attire_id: string; pool: PoolName }[]): SdMetrics {
  const p = player(ctx, playerId);
  const emb = ctx.pipeline.avatar_embeddings;
  const n = recs.length || 1;
  const similarity = recs.reduce((s, r) => s + styleSim(ctx, p.taste, emb[r.attire_id]), 0) / n;
  let pairs = 0;
  let div = 0;
  for (let i = 0; i < recs.length; i++)
    for (let j = i + 1; j < recs.length; j++) {
      div += 1 - styleSim(ctx, emb[recs[i].attire_id], emb[recs[j].attire_id]);
      pairs++;
    }
  const novelty = recs.reduce((s, r) => s + (1 - ctx.popularity[r.attire_id]), 0) / n;
  const graph = ctx.pipeline.social_graphs.find((g) => g.player_id === playerId)!;
  const friends = graph.links.filter((l) => l.source === playerId || l.target === playerId).map((l) => (l.source === playerId ? l.target : l.source));
  const friendOwned = new Set(friends.flatMap((f) => player(ctx, f).owned));
  const social_share = recs.filter((r) => friendOwned.has(r.attire_id)).length / n;
  const pool_mix = Object.fromEntries(POOLS.map((k) => [k, +(recs.filter((r) => r.pool === k).length / n).toFixed(3)])) as Record<PoolName, number>;
  return {
    similarity: +similarity.toFixed(3),
    diversity: +(pairs ? div / pairs : 0).toFixed(3),
    novelty: +novelty.toFixed(3),
    social_share: +social_share.toFixed(3),
    pool_mix,
  };
}

/** One full tuning round: match → select → compose → model_3 evaluate → select → tool_4 evaluate */
export async function runTuningRound(ctx: Context, playerId: string, ratio: RatioSettings, round: number): Promise<TuningRound> {
  const ratio_settings: RatioSettings = {
    weights: normalizeWeights(ratio.weights),
    pool_size: Math.max(4, Math.min(30, Math.round(ratio.pool_size || 12))),
    k: Math.max(3, Math.min(15, Math.round(ratio.k || 8))),
  };
  const candidate_pools = matchPools(ctx, playerId, ratio_settings.pool_size);
  const sampled_pools = samplePools(candidate_pools, ratio_settings);
  const fused_candidates = fusePools(sampled_pools);
  const candidate_scores = await scoreCandidates(ctx, playerId, fused_candidates);
  const recommendations = topK(candidate_scores, ratio_settings.k);
  const sd_metrics = sdMetrics(ctx, playerId, recommendations);
  return { round, player_id: playerId, ratio_settings, candidate_pools, sampled_pools, fused_candidates, candidate_scores, recommendations, sd_metrics };
}
