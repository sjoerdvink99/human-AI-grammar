import test from 'node:test';
import assert from 'node:assert/strict';
import { generateData } from '../server/data/generate.js';
import { extractFromLogs, composePreferences } from '../server/tools/tool1_extract.js';
import { matchCandidates, sampleChannels, fuseCandidates, validateRatios, executeGroup, preRankScores, selectTop } from '../server/tools/tool3_pipeline.js';
import { computeSdMetrics, computeGroupMetrics } from '../server/tools/tool4_metrics.js';
import { TASKS } from '../server/model/tasks.js';
import { extractJson } from '../server/model/claudeCli.js';

const { logs, profiles, attire } = generateData({ nPlayers: 40, seed: 3 });
const { socialGraphs, preferenceFeatures, adjacency } = extractFromLogs(logs, profiles);
const soc = TASKS.graph_embedding.local({ socialGraphs });
const ava = TASKS.visual_embedding.local({ attireImages: attire });
const prefs = composePreferences(preferenceFeatures, soc, ava);
const ctx = { prefs, adjacency, byId: new Map(prefs.map((p) => [p.id, p])) };

test('tool_1 extract produces one ego graph and one feature row per player', () => {
  assert.equal(socialGraphs.length, 40);
  assert.equal(preferenceFeatures.length, 40);
  assert.ok(prefs.every((p) => Object.keys(p.channels).length === 4));
});

test('ratio_settings are normalized', () => {
  const r = validateRatios({ fusion: { social: 2, gameplay: 2, avatar: 0, baseline: 0 }, tiers: { social: { high: 0.5, mid: 0.5, low: 1 } }, total: 999 });
  assert.equal(r.fusion.social, 0.5);
  assert.equal(r.tiers.social.low, 0.5);
  assert.equal(r.total, 80);
});

test('tool_3 match/select/compose respects fusion weights and excludes friends', () => {
  const pid = prefs[0].id;
  const pools = matchCandidates(ctx, pid);
  const friends = Object.keys(adjacency[pid]);
  for (const pool of pools) assert.ok(pool.candidates.every((c) => !friends.includes(c.id) && c.id !== pid));
  const r = validateRatios({ fusion: { social: 1, gameplay: 0, avatar: 0, baseline: 0 }, total: 20 });
  const sampled = sampleChannels(pools, r, pid);
  assert.equal(sampled.find((s) => s.channel === 'gameplay').candidates.length, 0);
  const fused = fuseCandidates(ctx, pid, sampled);
  assert.ok(fused.length > 0 && fused.every((c) => c.sources[0].channel === 'social'));
  const recs = selectTop(fused, preRankScores(fused, r), 5);
  const m = computeSdMetrics(ctx, pid, recs);
  assert.ok(m.similarity >= 0 && m.similarity <= 1 && m.diversity >= 0 && m.diversity <= 1);
});

test('tool_3 execute + tool_4 group metrics', () => {
  const r = validateRatios({});
  const g = executeGroup(ctx, Object.fromEntries(prefs.slice(0, 5).map((p) => [p.id, r])));
  assert.equal(g.length, 5);
  assert.equal(computeGroupMetrics(ctx, g).perPlayer.length, 5);
});

test('model output validation rejects incomplete embeddings and unknown players', () => {
  assert.throws(() => TASKS.graph_embedding.validate({ embeddings: soc.slice(1) }, { socialGraphs }));
  assert.throws(() => TASKS.active_select.validate({ uncertain: [{ id: 'NOPE', uncertainty: 1 }] }, { players: [{ id: 'P001' }], k: 1 }));
  const v = TASKS.propagate.validate({ assignments: [{ id: 'P002', weights: { P001: 3, P003: 1 }, confidence: 7 }] }, { references: [{ id: 'P001' }, { id: 'P003' }], players: [{ id: 'P002' }] });
  assert.deepEqual(v[0].weights, { P001: 0.75, P003: 0.25 });
  assert.equal(v[0].confidence, 1);
});

test('extractJson tolerates fences', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});
