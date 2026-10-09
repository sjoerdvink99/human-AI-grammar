// Tests for the deterministic tool steps (no model calls).
import { test } from "node:test";
import assert from "node:assert/strict";
import { POOLS, SOCIAL_AXES, STYLE_AXES, type PipelineResult } from "../shared/types.ts";
import { generateDataset } from "./data.ts";
import { composePlayerPreferences, extractGraphsAndFeatures, projectPreferences } from "./pipeline.ts";
import { buildContext, fusePools, heuristicScores, matchPools, normalizeWeights, samplePools, sdMetrics, topK } from "./recommend.ts";
import { groupMetrics, runGroup } from "./group.ts";
import { extractJson } from "./model.ts";

const ds = generateDataset();
const { social_graphs, preference_features } = extractGraphsAndFeatures(ds);
// fake embeddings stand in for model_1 / model_2 outputs
const social_embeddings = Object.fromEntries(preference_features.map((f, i) => [f.player_id, SOCIAL_AXES.map((_, j) => ((i * 7 + j * 3) % 10) / 10)]));
const avatar_embeddings = Object.fromEntries(ds.attire_images.map((a, i) => [a.id, STYLE_AXES.map((_, j) => ((i * 5 + j * 11) % 13) / 13)]));
const player_preferences = composePlayerPreferences(preference_features, social_embeddings, avatar_embeddings);
const pipeline: PipelineResult = { social_graphs, preference_features, social_embeddings, avatar_embeddings, player_preferences, preference_projections: projectPreferences(player_preferences) };
const ctx = buildContext(ds.attire_images, pipeline);

test("tool_1 extract builds one ego graph and feature row per player", () => {
  assert.equal(social_graphs.length, 60);
  assert.equal(preference_features.length, 60);
  for (const g of social_graphs) assert.ok(g.nodes.includes(g.player_id));
});

test("tool_2 translate gives three 2D projections", () => {
  assert.equal(pipeline.preference_projections.length, 3);
  for (const p of pipeline.preference_projections) assert.ok(p.points.every((q) => isFinite(q.x) && isFinite(q.y)));
});

test("tool_3 select follows the ratio and produces unique candidates", () => {
  const pools = matchPools(ctx, "P01", 12);
  const ratio = { weights: { style: 0.5, social: 0.25, popular: 0.25, explore: 0 }, pool_size: 12, k: 8 };
  const sampled = samplePools(pools, ratio);
  assert.equal(sampled.explore.length, 0);
  assert.equal(sampled.style.length, 8);
  const fused = fusePools(sampled);
  assert.equal(new Set(fused.map((f) => f.attire_id)).size, fused.length);
  const owned = new Set(player_preferences[0].owned);
  assert.ok(fused.every((f) => !owned.has(f.attire_id)));
});

test("normalizeWeights sums to 1 and handles zeros", () => {
  const w = normalizeWeights({ style: 2, social: 2, popular: 0, explore: 0 });
  assert.equal(w.style, 0.5);
  const z = normalizeWeights({ style: 0, social: 0, popular: 0, explore: 0 });
  assert.equal(POOLS.reduce((s, k) => s + z[k], 0), 1);
});

test("topK and tool_4 metrics", () => {
  const fused = fusePools(samplePools(matchPools(ctx, "P02", 12), { weights: normalizeWeights({ style: 1, social: 1, popular: 1, explore: 1 }), pool_size: 12, k: 6 }));
  const recs = topK(heuristicScores(ctx, "P02", fused), 6);
  assert.equal(recs.length, 6);
  const m = sdMetrics(ctx, "P02", recs);
  for (const v of [m.similarity, m.diversity, m.novelty, m.social_share]) assert.ok(v >= 0 && v <= 1);
});

test("tool_3 execute and group metrics", () => {
  const refs = [{ player_id: "P01", ratio_settings: { weights: normalizeWeights({ style: 1, social: 0, popular: 0, explore: 0 }), pool_size: 12, k: 8 }, sd_metrics: sdMetrics(ctx, "P01", []) }];
  const recs = runGroup(ctx, ["P01", "P05", "P09"], refs, []);
  assert.equal(recs.length, 3);
  assert.ok(recs[0].is_reference);
  const gm = groupMetrics(ctx, refs, [], recs, []);
  assert.equal(gm.members, 3);
});

test("extractJson handles fenced output", () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a": [1]}\n```'), { a: [1] });
});
