import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureData, readCsv } from './data/generate.js';
import { runProcess1 } from './process1.js';
import { CHANNELS } from './tools/tool1_extract.js';
import { matchCandidates, sampleChannels, fuseCandidates, selectTop, validateRatios, defaultRatios, executeGroup, overallSim } from './tools/tool3_pipeline.js';
import { computeSdMetrics, computeGroupMetrics } from './tools/tool4_metrics.js';
import { runModel, PROVIDER } from './model/index.js';
import { VISUAL_AXES } from './model/tasks.js';
import { round } from './util.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT) || 5173;

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/vendor/d3', express.static(path.join(ROOT, 'node_modules/d3/dist')));
app.use('/attire', express.static(path.join(DATA, 'attire')));

// ------------------------------------------------------------------ session state
const state = {
  p1: { status: 'starting', steps: [] },
  ctx: null, // { prefs, byId, adjacency, projections }
  referenceRatios: new Map(), // reference_ratios_1: playerId -> { ratios, sdMetrics, origin }
  propagationRounds: [],
};

function profileOf(p) {
  const modes = Object.entries(p).filter(([k]) => k.startsWith('share_'));
  const top = modes.sort((a, b) => b[1] - a[1])[0]?.[0].slice(6);
  return { level: p.level, region: p.region, age_band: p.age_band, top_mode: top, friends: p.friends };
}

function requireCtx(res) {
  if (!state.ctx) {
    res.status(503).json({ error: 'Process 1 is still running' });
    return false;
  }
  return true;
}

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: e.message });
});

// ------------------------------------------------------------------ process 1
app.get('/api/status', (_req, res) => res.json({ ...state.p1, provider: PROVIDER, visualAxes: VISUAL_AXES }));

app.get('/api/players', (_req, res) => {
  if (!requireCtx(res)) return;
  res.json({ players: state.ctx.prefs, projections: state.ctx.projections, adjacency: state.ctx.adjacency, channels: CHANNELS });
});

// ------------------------------------------------------------------ process 2 (and P3.7–P3.13 for uncertain players)
// [tool_3 match] selected_player -> candidate_pools*
app.post('/api/match', (req, res) => {
  if (!requireCtx(res)) return;
  try {
    res.json({ candidatePools: matchCandidates(state.ctx, req.body.playerId), defaultRatios: initialRatiosFor(req.body.playerId) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function initialRatiosFor(playerId) {
  // An already-accepted or propagated ratio is the natural starting point; otherwise defaults.
  if (state.referenceRatios.has(playerId)) return state.referenceRatios.get(playerId).ratios;
  const last = state.propagationRounds.at(-1);
  const prop = last?.propagated.find((p) => p.id === playerId);
  return prop ? prop.ratios : defaultRatios();
}

// [tool_3 select] -> [tool_3 compose] -> [model_3 evaluate] -> [tool_3 select] -> [tool_4 evaluate]
app.post('/api/run', wrap(async (req, res) => {
  if (!requireCtx(res)) return;
  const { playerId } = req.body;
  const ratios = validateRatios(req.body.ratioSettings);
  const candidatePools = matchCandidates(state.ctx, playerId);
  const sampledPools = sampleChannels(candidatePools, ratios, playerId);
  const fusedCandidates = fuseCandidates(state.ctx, playerId, sampledPools);
  const me = state.ctx.byId.get(playerId);
  const rankInput = {
    player: me,
    candidates: fusedCandidates.map((c) => ({ ...c, profile: profileOf(state.ctx.byId.get(c.id)) })),
  };
  const scored = await runModel('rank', rankInput);
  const recommendations = selectTop(fusedCandidates, scored.output, ratios.topK).map((r) => ({ ...r, profile: profileOf(state.ctx.byId.get(r.id)) }));
  const sdMetrics = computeSdMetrics(state.ctx, playerId, recommendations);
  res.json({
    ratioSettings: ratios,
    sampledPools: sampledPools.map((p) => ({ channel: p.channel, ids: p.candidates.map((c) => c.id) })),
    fusedCandidates,
    candidateScores: scored.output,
    recommendations,
    sdMetrics,
    model: { provider: scored.provider, fallbackReason: scored.fallbackReason },
  });
}));

// ------------------------------------------------------------------ process 3
app.get('/api/references', (_req, res) => res.json({ referenceRatios: [...state.referenceRatios].map(([id, r]) => ({ playerId: id, ...r })), rounds: state.propagationRounds }));

// [human assign] selected/uncertain player's accepted ratio_settings -> reference_ratios
app.post('/api/references', (req, res) => {
  if (!requireCtx(res)) return;
  const { playerId, ratioSettings, sdMetrics, origin } = req.body;
  if (!state.ctx.byId.has(playerId)) return res.status(400).json({ error: 'unknown player' });
  state.referenceRatios.set(playerId, { ratios: validateRatios(ratioSettings), sdMetrics: sdMetrics ?? null, origin: origin ?? 'representative', acceptedAt: new Date().toISOString() });
  res.json({ ok: true, count: state.referenceRatios.size });
});

app.delete('/api/references/:id', (req, res) => {
  state.referenceRatios.delete(req.params.id);
  res.json({ ok: true });
});

function blendRatios(weights) {
  const acc = { fusion: {}, tiers: {}, total: 0, topK: 0 };
  for (const c of CHANNELS) {
    acc.fusion[c] = 0;
    acc.tiers[c] = { high: 0, mid: 0, low: 0 };
  }
  for (const [refId, w] of Object.entries(weights)) {
    const r = state.referenceRatios.get(refId).ratios;
    for (const c of CHANNELS) {
      acc.fusion[c] += w * r.fusion[c];
      for (const t of ['high', 'mid', 'low']) acc.tiers[c][t] += w * r.tiers[c][t];
    }
    acc.total += w * r.total;
    acc.topK += w * r.topK;
  }
  return validateRatios(acc);
}

// [model_4 assign] -> [tool_3 execute] -> [model_5 select] -> [tool_4 evaluate]
app.post('/api/propagate', wrap(async (req, res) => {
  if (!requireCtx(res)) return;
  const group = (req.body.playerGroup || []).filter((id) => state.ctx.byId.has(id));
  if (!state.referenceRatios.size) return res.status(400).json({ error: 'Assign at least one reference ratio first' });
  if (!group.length) return res.status(400).json({ error: 'Select a player group first' });
  const refIds = [...state.referenceRatios.keys()];
  const references = refIds.map((id) => {
    const r = state.referenceRatios.get(id).ratios;
    return { id, profile: state.ctx.byId.get(id), summary: { fusion: r.fusion, high_share: round(CHANNELS.reduce((a, c) => a + r.fusion[c] * r.tiers[c].high, 0)) } };
  });
  const unlabeled = group.filter((id) => !state.referenceRatios.has(id));
  const players = unlabeled.map((id) => {
    const p = state.ctx.byId.get(id);
    return { id, profile: p, simToRefs: Object.fromEntries(refIds.map((r) => [r, round(overallSim(p, state.ctx.byId.get(r)))])) };
  });

  // model_4: propagated_ratios + propagation_confidences
  const prop = players.length ? await runModel('propagate', { references, players }) : { output: [], provider: 'none' };
  const propagated = prop.output.map((a) => ({ id: a.id, weights: a.weights, ratios: blendRatios(a.weights) }));
  const confidences = prop.output.map((a) => ({ id: a.id, confidence: a.confidence }));

  // tool_3 execute: group_recommendations (references use their own accepted ratios)
  const ratiosByPlayer = Object.fromEntries([
    ...propagated.map((p) => [p.id, p.ratios]),
    ...group.filter((id) => state.referenceRatios.has(id)).map((id) => [id, state.referenceRatios.get(id).ratios]),
  ]);
  const groupRecommendations = executeGroup(state.ctx, ratiosByPlayer);

  // model_5: uncertain_players
  const k = Math.min(5, players.length);
  let uncertain = { output: [], provider: 'none' };
  if (k > 0) {
    const recBy = new Map(groupRecommendations.map((g) => [g.playerId, g.recommendations]));
    const alInput = {
      k,
      players: propagated.map((p) => {
        const recs = recBy.get(p.id) || [];
        const pr = profileOf(state.ctx.byId.get(p.id));
        return {
          id: p.id,
          confidence: confidences.find((c) => c.id === p.id).confidence,
          weights: p.weights,
          profile: pr,
          recs_same_region: recs.filter((r) => state.ctx.byId.get(r.id).region === pr.region).length,
          recs_n: recs.length,
          rec_mean_sim: round(recs.reduce((a, r) => a + CHANNELS.reduce((x, c) => x + r.sims[c], 0) / 4, 0) / (recs.length || 1)),
        };
      }),
    };
    uncertain = await runModel('active_select', alInput);
  }

  // tool_4: group_metrics
  const groupMetrics = computeGroupMetrics(state.ctx, groupRecommendations);

  const round_ = {
    round: state.propagationRounds.length + 1,
    at: new Date().toISOString(),
    playerGroup: group,
    referenceIds: refIds,
    propagated,
    confidences,
    groupRecommendations: groupRecommendations.map((g) => ({ playerId: g.playerId, ids: g.recommendations.map((r) => r.id) })),
    uncertainPlayers: uncertain.output,
    groupMetrics,
    models: {
      model_4: { provider: prop.provider, fallbackReason: prop.fallbackReason },
      model_5: { provider: uncertain.provider, fallbackReason: uncertain.fallbackReason },
    },
  };
  state.propagationRounds.push(round_);
  res.json(round_);
}));

// ------------------------------------------------------------------ boot
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT} (model provider: ${PROVIDER})`));

ensureData(DATA);
const gameLogs = readCsv(path.join(DATA, 'game_logs.csv'));
const profiles = readCsv(path.join(DATA, 'profiles.csv'));
const attireImages = profiles.map((p) => ({ id: p.id, svg: fs.readFileSync(path.join(DATA, 'attire', `${p.id}.svg`), 'utf8') }));
runProcess1({ gameLogs, profiles, attireImages, cacheFile: path.join(DATA, 'cache', 'process1.json'), status: state.p1 })
  .then((ctx) => {
    state.ctx = ctx;
    state.p1.status = 'ready';
  })
  .catch((e) => {
    console.error(e);
    state.p1.status = 'error';
    state.p1.error = e.message;
  });
