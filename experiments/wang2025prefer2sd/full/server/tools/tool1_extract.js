// tool_1 = game-log feature extraction and processing.
//   [tool_1 extract]: game_logs_1 + attire_images_1* -> social_graphs_1* + preference_features_1 (+ attire_images_1*)
//   [tool_1 compose]: social_embeddings_1* + avatar_embeddings_1* + preference_features_1 -> player_preferences_1
import { MODES, REGIONS, AGE_BANDS } from '../data/generate.js';
import { standardize, round } from '../util.js';

export const CHANNELS = ['social', 'gameplay', 'avatar', 'baseline'];

/** [tool_1 extract] */
export function extractFromLogs(gameLogs, profiles) {
  const ids = profiles.map((p) => p.id);
  const adj = new Map(ids.map((id) => [id, new Map()]));
  const stats = new Map(ids.map((id) => [id, { modes: Object.fromEntries(MODES.map((m) => [m, 0])), sessions: 0, dur: 0, wins: 0, compet: 0, social: 0 }]));

  for (const row of gameLogs) {
    const s = stats.get(row.player);
    if (!s) continue;
    if (row.event === 'match') {
      s.sessions += 1;
      s.modes[row.mode] += 1;
      s.dur += row.duration;
      if (row.mode !== 'creative') {
        s.compet += 1;
        s.wins += row.won;
      }
    } else if (row.partner && adj.has(row.partner)) {
      s.social += 1;
      const w = row.event === 'gift' ? 2 : 1;
      adj.get(row.player).set(row.partner, (adj.get(row.player).get(row.partner) || 0) + w);
      adj.get(row.partner).set(row.player, (adj.get(row.partner).get(row.player) || 0) + w);
    }
  }

  // social_graphs_1*: one ego network per player (ego, its friends, and ties among them)
  const socialGraphs = ids.map((id) => {
    const nbrs = [...adj.get(id).keys()];
    const nodes = [id, ...nbrs];
    const set = new Set(nodes);
    const links = [];
    for (const a of nodes) {
      for (const [b, w] of adj.get(a)) {
        if (set.has(b) && a < b) links.push({ source: a, target: b, weight: w });
      }
    }
    return { player: id, nodes, links };
  });

  // preference_features_1: gameplay + baseline preferences per player
  const preferenceFeatures = profiles.map((p) => {
    const s = stats.get(p.id);
    const row = { id: p.id };
    for (const m of MODES) row[`share_${m}`] = round(s.sessions ? s.modes[m] / s.sessions : 0);
    row.sessions = s.sessions;
    row.avg_duration = round(s.sessions ? s.dur / s.sessions : 0, 1);
    row.win_rate = round(s.compet ? s.wins / s.compet : 0);
    row.social_actions = s.social;
    row.friends = adj.get(p.id).size;
    row.level = p.level;
    row.region = p.region;
    row.age_band = p.ageBand;
    row.spend_tier = p.spendTier;
    row.peak_hour = p.peakHour;
    return row;
  });

  return { socialGraphs, preferenceFeatures, adjacency: Object.fromEntries([...adj].map(([k, v]) => [k, Object.fromEntries(v)])) };
}

export const GAMEPLAY_COLS = [...MODES.map((m) => `share_${m}`), 'sessions', 'avg_duration', 'win_rate'];

function baselineVector(r) {
  return [
    r.level / 100,
    r.spend_tier / 3,
    ...REGIONS.map((g) => (r.region === g ? 1 : 0)),
    AGE_BANDS.indexOf(r.age_band) / 3,
    Math.sin((2 * Math.PI * r.peak_hour) / 24) * 0.5,
    Math.cos((2 * Math.PI * r.peak_hour) / 24) * 0.5,
  ];
}

/** [tool_1 compose] -> player_preferences_1 (one row per player, with one vector per preference channel). */
export function composePreferences(preferenceFeatures, socialEmbeddings, avatarEmbeddings) {
  const soc = new Map(socialEmbeddings.map((e) => [e.id, e.vector]));
  const ava = new Map(avatarEmbeddings.map((e) => [e.id, e.vector]));
  const gameplayZ = standardize(preferenceFeatures.map((r) => GAMEPLAY_COLS.map((c) => r[c])));
  const socialZ = standardize(preferenceFeatures.map((r) => soc.get(r.id)));
  const avatarZ = standardize(preferenceFeatures.map((r) => ava.get(r.id)));
  return preferenceFeatures.map((r, i) => ({
    ...r,
    social_embedding: soc.get(r.id),
    avatar_embedding: ava.get(r.id),
    channels: {
      social: socialZ[i].map((v) => round(v)),
      gameplay: gameplayZ[i].map((v) => round(v)),
      avatar: avatarZ[i].map((v) => round(v)),
      baseline: baselineVector(r).map((v) => round(v)),
    },
  }));
}
