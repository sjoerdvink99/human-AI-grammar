// Process 3: reference_ratios → model_4 assign → tool_3 execute → model_5 select → tool_4 evaluate
import {
  POOLS,
  SOCIAL_AXES,
  STYLE_AXES,
  type GroupMetrics,
  type GroupRecommendation,
  type GroupRun,
  type PoolName,
  type PropagatedRatio,
  type ReferenceRatio,
  type UncertainPlayer,
} from "../shared/types.ts";
import { callModel } from "./model.ts";
import { fusePools, heuristicScores, matchPools, normalizeWeights, samplePools, sdMetrics, topK, type Context } from "./recommend.ts";

function summary(ctx: Context, id: string) {
  const p = ctx.pipeline.player_preferences.find((x) => x.player_id === id)!;
  const named = (axes: readonly string[], v: number[]) => Object.fromEntries(axes.map((a, i) => [a, v[i]]));
  return { id, taste: named(STYLE_AXES, p.taste), social: named(SOCIAL_AXES, p.social), activity: p.activity, spend: p.spend, friends: p.friends, owned_count: p.owned.length };
}

/** [model_4 assign]~ player_group + reference_ratios → propagated_ratios + propagation_confidences */
export async function propagateRatios(ctx: Context, group: string[], refs: ReferenceRatio[]): Promise<PropagatedRatio[]> {
  const refIds = new Set(refs.map((r) => r.player_id));
  const targets = group.filter((id) => !refIds.has(id));
  if (!targets.length) return [];
  if (!refs.length) throw new Error("assign at least one reference ratio first");
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel<{ assignments: any[] }>({
      role: "model_4 assign",
      system: "You propagate tuned recommendation settings across similar players in a game analytics tool. You output only JSON.",
      prompt: `Recommendations mix four candidate pools: style (items similar to the player's attire taste), social (items their friends own), popular (globally popular), explore (unlike their usual taste).
Analysts tuned the pool ratio for these reference players :
${JSON.stringify(refs.map((r) => ({ ...summary(ctx, r.player_id), tuned_ratio: r.ratio_settings.weights, resulting_metrics: r.sd_metrics })))}

Assign a pool ratio to each of these other group members, based on which reference players they resemble and how. Give a confidence in [0,1] that the ratio suits the player (low when the player resembles no reference well or sits between references), the id of the nearest reference, and a rationale of at most 15 words.
${JSON.stringify(targets.map((id) => summary(ctx, id)))}

Return JSON only: {"assignments": [{"player_id": "...", "weights": {"style": 0, "social": 0, "popular": 0, "explore": 0}, "nearest_reference": "...", "confidence": 0.0, "rationale": "..."}]} with one entry for each of the ${targets.length} players.`,
    }).catch((e) => {
      if (attempt === 1) throw e;
      return null;
    });
    if (!raw) continue;
    const byId = new Map((raw.assignments ?? []).map((a) => [a.player_id, a]));
    if (targets.every((id) => byId.get(id)?.weights && typeof byId.get(id)?.confidence === "number")) {
      return targets.map((id) => {
        const a = byId.get(id);
        return {
          player_id: id,
          weights: normalizeWeights(a.weights),
          nearest_reference: refIds.has(a.nearest_reference) ? a.nearest_reference : refs[0].player_id,
          confidence: +Math.max(0, Math.min(1, a.confidence)).toFixed(3),
          rationale: String(a.rationale ?? "").slice(0, 160),
        };
      });
    }
    if (attempt === 1) throw new Error("model_4 assign: assignments missing for some players");
  }
  throw new Error("model_4 assign failed");
}

/** [tool_3 execute] run the recommendation pipeline for every group member with its (reference or propagated) ratio */
export function runGroup(ctx: Context, group: string[], refs: ReferenceRatio[], propagated: PropagatedRatio[], k = 8, poolSize = 12): GroupRecommendation[] {
  return group.map((id) => {
    const ref = refs.find((r) => r.player_id === id);
    const weights: Record<PoolName, number> = ref?.ratio_settings.weights ?? propagated.find((p) => p.player_id === id)?.weights ?? normalizeWeights({ style: 1, social: 1, popular: 1, explore: 1 });
    const kk = ref?.ratio_settings.k ?? k;
    const ratio = { weights, k: kk, pool_size: ref?.ratio_settings.pool_size ?? poolSize };
    const fused = fusePools(samplePools(matchPools(ctx, id, ratio.pool_size), ratio));
    const recs = topK(heuristicScores(ctx, id, fused), kk);
    return { player_id: id, is_reference: !!ref, weights, recommendations: recs.map((r) => r.attire_id), sd_metrics: sdMetrics(ctx, id, recs) };
  });
}

/** [model_5 select]~ flag members whose propagated ratio or results look unreliable */
export async function flagUncertain(
  ctx: Context,
  refs: ReferenceRatio[],
  propagated: PropagatedRatio[],
  recs: GroupRecommendation[],
): Promise<UncertainPlayer[]> {
  if (!propagated.length) return [];
  const rows = propagated.map((p) => {
    const r = recs.find((x) => x.player_id === p.player_id)!;
    return { player_id: p.player_id, confidence: p.confidence, nearest_reference: p.nearest_reference, weights: p.weights, metrics: r.sd_metrics, profile: summary(ctx, p.player_id) };
  });
  const raw = await callModel<{ uncertain: UncertainPlayer[] }>({
    role: "model_5 select",
    system: "You audit propagated recommendation settings in a game analytics tool. You output only JSON.",
    prompt: `Reference players and their analyst-tuned results:
${JSON.stringify(refs.map((r) => ({ player_id: r.player_id, weights: r.ratio_settings.weights, metrics: r.sd_metrics })))}

Group members with model-propagated ratios, their propagation confidence, and the resulting recommendation metrics (similarity to taste, diversity, novelty, social_share, pool_mix):
${JSON.stringify(rows)}

Select the players whose propagated ratio is most likely wrong and who an analyst should tune by hand: low confidence, metrics that diverge from their nearest reference, or profiles unlike any reference. Select at most ${Math.max(1, Math.ceil(rows.length / 3))} players, most uncertain first, each with a reason of at most 15 words.
Return JSON only: {"uncertain": [{"player_id": "...", "reason": "..."}]}`,
  });
  const valid = new Set(propagated.map((p) => p.player_id));
  const seen = new Set<string>();
  return (raw.uncertain ?? [])
    .filter((u) => valid.has(u.player_id) && !seen.has(u.player_id) && seen.add(u.player_id))
    .map((u) => ({ player_id: u.player_id, reason: String(u.reason ?? "").slice(0, 160) }));
}

/** [tool_4 evaluate] group_recommendations + propagation_confidences → group_metrics */
export function groupMetrics(ctx: Context, refs: ReferenceRatio[], propagated: PropagatedRatio[], recs: GroupRecommendation[], uncertain: UncertainPlayer[]): GroupMetrics {
  const n = recs.length || 1;
  const mean = (f: (r: GroupRecommendation) => number) => +(recs.reduce((s, r) => s + f(r), 0) / n).toFixed(3);
  const items = new Set(recs.flatMap((r) => r.recommendations));
  return {
    members: recs.length,
    references: refs.filter((r) => recs.some((x) => x.player_id === r.player_id)).length,
    mean_similarity: mean((r) => r.sd_metrics.similarity),
    mean_diversity: mean((r) => r.sd_metrics.diversity),
    mean_novelty: mean((r) => r.sd_metrics.novelty),
    mean_confidence: propagated.length ? +(propagated.reduce((s, p) => s + p.confidence, 0) / propagated.length).toFixed(3) : 1,
    catalogue_coverage: +(items.size / ctx.attire.length).toFixed(3),
    uncertain: uncertain.length,
  };
}

export async function runProcess3(ctx: Context, group: string[], refs: ReferenceRatio[]): Promise<GroupRun> {
  const propagated_ratios = await propagateRatios(ctx, group, refs);
  const group_recommendations = runGroup(ctx, group, refs, propagated_ratios);
  const uncertain_players = await flagUncertain(ctx, refs, propagated_ratios, group_recommendations);
  const group_metrics = groupMetrics(ctx, refs, propagated_ratios, group_recommendations, uncertain_players);
  return { propagated_ratios, group_recommendations, uncertain_players, group_metrics };
}

export { POOLS };
