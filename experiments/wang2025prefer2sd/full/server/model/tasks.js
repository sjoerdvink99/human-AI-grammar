// One task definition per model operation in the design:
//   graph_embedding  = [model_1 translate]  social_graphs_1*            -> social_embeddings_1*
//   visual_embedding = [model_2 translate]  attire_images_1*            -> avatar_embeddings_1*
//   rank             = [model_3 evaluate]   fused_candidates            -> candidate_scores
//   propagate        = [model_4 assign]     player_group + reference_ratios -> propagated_ratios + propagation_confidences
//   active_select    = [model_5 select]     propagated ratios/confidences + group_recommendations -> uncertain_players
// Each task has: prompt(input) for generative providers, validate(raw, input) that enforces the
// representation's contract, and local(input), a deterministic algorithmic implementation.
import { mulberry32, round, clamp, mean } from '../util.js';

export const EMBED_DIM = 6;

function checkVectors(list, ids, dim) {
  if (!Array.isArray(list)) throw new Error('embeddings must be an array');
  const m = new Map();
  for (const e of list) {
    if (!e || typeof e.id !== 'string' || !Array.isArray(e.vector) || e.vector.length !== dim) continue;
    const v = e.vector.map(Number);
    if (v.some((x) => !Number.isFinite(x))) continue;
    m.set(e.id, v.map((x) => round(clamp(x, -5, 5))));
  }
  const missing = ids.filter((id) => !m.has(id));
  if (missing.length) throw new Error(`embedding missing or malformed for ${missing.length} players (e.g. ${missing.slice(0, 3).join(', ')})`);
  return ids.map((id) => ({ id, vector: m.get(id) }));
}

function randomProjection(rows, dim, seed) {
  const rng = mulberry32(seed);
  const d = rows[0].length;
  const gauss = () => Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(2 * Math.PI * rng());
  const R = Array.from({ length: d }, () => Array.from({ length: dim }, gauss));
  return rows.map((r) => Array.from({ length: dim }, (_, k) => r.reduce((a, v, j) => a + v * R[j][k], 0)));
}

// ---------------------------------------------------------------- model_1
const graph_embedding = {
  prompt({ socialGraphs }) {
    const lines = socialGraphs.map((g) => {
      const ties = g.links.filter((l) => l.source === g.player || l.target === g.player).map((l) => `${l.source === g.player ? l.target : l.source}:${l.weight}`);
      return `${g.player} -> ${ties.join(' ') || '(no friends)'}`;
    });
    return `TASK: graph embedding (model_1). Act as a graph embedding model (like node2vec) over the in-game social network below.
Each line is "player -> friend:tie_weight ...". Tie weight counts team-ups/chats (1) and gifts (2).
Produce a ${EMBED_DIM}-dimensional embedding per player, values in [-1, 1], such that players who are connected,
share many friends, or sit in the same community get nearby vectors, and players with similar structural roles
(hubs, peripheral, bridges) share some dimensions. Isolated players should still get a vector reflecting their isolation.

SOCIAL NETWORK (${socialGraphs.length} players):
${lines.join('\n')}

Return JSON: {"embeddings":[{"id":"P001","vector":[${Array(EMBED_DIM).fill('0.0').join(',')}]}, ...]} with exactly one entry per player listed above.`;
  },
  validate(raw, { socialGraphs }) {
    return checkVectors(raw?.embeddings, socialGraphs.map((g) => g.player), EMBED_DIM);
  },
  local({ socialGraphs }) {
    // Random-walk proximity (3 steps with restart) followed by a seeded random projection.
    const ids = socialGraphs.map((g) => g.player);
    const idx = new Map(ids.map((id, i) => [id, i]));
    const n = ids.length;
    const A = Array.from({ length: n }, (_, i) => {
      const row = new Array(n).fill(0);
      row[i] = 1;
      return row;
    });
    for (const g of socialGraphs)
      for (const l of g.links) {
        const a = idx.get(l.source);
        const b = idx.get(l.target);
        A[a][b] = Math.max(A[a][b], l.weight);
        A[b][a] = Math.max(A[b][a], l.weight);
      }
    const P = A.map((r) => {
      const s = r.reduce((x, y) => x + y, 0);
      return r.map((v) => v / s);
    });
    let M = P;
    let S = P.map((r) => [...r]);
    for (let step = 0; step < 2; step++) {
      M = M.map((r) => P[0].map((_, j) => r.reduce((a, v, k) => a + v * P[k][j], 0)));
      S = S.map((r, i) => r.map((v, j) => v + 0.6 ** (step + 1) * M[i][j]));
    }
    const proj = randomProjection(S.map((r) => r.map((v) => v * n)), EMBED_DIM, 11);
    const scale = Math.max(...proj.flat().map(Math.abs)) || 1;
    return ids.map((id, i) => ({ id, vector: proj[i].map((v) => round(v / scale)) }));
  },
};

// ---------------------------------------------------------------- model_2
const VISUAL_AXES = ['warmth', 'saturation', 'brightness', 'ornateness', 'headwear', 'silhouette'];
function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
}
const visual_embedding = {
  prompt({ attireImages }) {
    const imgs = attireImages.map((a) => `### ${a.id}\n${a.svg.replace(/\s+/g, ' ').replace(/ data-[a-z]+="[^"]*"/g, '')}`);
    return `TASK: visual embedding (model_2). Act as a visual embedding model for player avatar outfits.
Below are ${attireImages.length} avatar images given as SVG source. Look at each rendered appearance (outfit colors,
pattern, headwear, accessories such as wings, capes, scarves, backpacks) and embed it as a ${EMBED_DIM}-dimensional vector
in [-1, 1] using these fixed axes in this order: ${VISUAL_AXES.join(', ')}.
Outfits that look alike must get nearby vectors.

${imgs.join('\n')}

Return JSON: {"embeddings":[{"id":"P001","vector":[${Array(EMBED_DIM).fill('0.0').join(',')}]}, ...]} with exactly one entry per image.`;
  },
  validate(raw, { attireImages }) {
    return checkVectors(raw?.embeddings, attireImages.map((a) => a.id), EMBED_DIM);
  },
  local({ attireImages }) {
    // Pixel-free appearance features read from the SVG's fills and parts.
    return attireImages.map(({ id, svg }) => {
      const fills = [...svg.matchAll(/fill="(#[0-9a-fA-F]{6})"/g)].map((m) => hexRgb(m[1]));
      const body = fills[1] || [0.5, 0.5, 0.5];
      const warmth = body[0] - body[2];
      const mx = Math.max(...body);
      const mn = Math.min(...body);
      const hat = /data-hat="(\w+)"/.exec(svg)?.[1] ?? 'none';
      const acc = /data-accessory="(\w+)"/.exec(svg)?.[1] ?? 'none';
      const pattern = /data-pattern="(\w+)"/.exec(svg)?.[1] ?? 'plain';
      const ornate = (pattern !== 'plain' ? 0.4 : 0) + (['wings', 'cape'].includes(acc) ? 0.6 : acc !== 'none' ? 0.3 : 0);
      const headwear = { none: -1, cap: -0.2, hood: 0, helmet: 0.3, bow: 0.7, crown: 1 }[hat] ?? 0;
      const silhouette = { none: -1, scarf: -0.3, backpack: 0, cape: 0.6, wings: 1 }[acc] ?? 0;
      return { id, vector: [warmth, mx - mn, (mx + mn) - 1, ornate * 2 - 1, headwear, silhouette].map((v) => round(v)) };
    });
  },
};

// ---------------------------------------------------------------- model_3
function compactPlayer(p) {
  return {
    id: p.id,
    modes: Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('share_')).map(([k, v]) => [k.slice(6), v])),
    win_rate: p.win_rate,
    level: p.level,
    region: p.region,
    age: p.age_band,
    spend: p.spend_tier,
    friends: p.friends,
  };
}
const rank = {
  prompt({ player, candidates }) {
    const rows = candidates.map((c) => ({
      id: c.id,
      via: c.sources.map((s) => `${s.channel}/${s.tier}`).join(' '),
      sim: c.sims,
      lvl: c.profile.level,
      region: c.profile.region,
      age: c.profile.age_band,
      top_mode: c.profile.top_mode,
      friends: c.profile.friends,
    }));
    return `TASK: friend-recommendation ranking (model_3). Act as a gradient-boosted decision tree ranking model trained to predict
the probability that the target player accepts a friend request from a candidate and then keeps playing together.
Useful signals: per-channel similarity (social, gameplay, avatar, baseline in [0,1]), shared region and age band,
close level, compatible favourite mode, and some candidates' openness (friend count). Do not favor one channel blindly.

TARGET PLAYER: ${JSON.stringify(compactPlayer(player))}

CANDIDATES (${rows.length}):
${rows.map((r) => JSON.stringify(r)).join('\n')}

Return JSON: {"scores":[{"id":"P001","score":0.0,"reason":"max 8 words"}, ...]} with one entry per candidate, score in [0,1].`;
  },
  validate(raw, { candidates }) {
    if (!Array.isArray(raw?.scores)) throw new Error('scores must be an array');
    const m = new Map(raw.scores.filter((s) => s && typeof s.id === 'string' && Number.isFinite(Number(s.score))).map((s) => [s.id, s]));
    const missing = candidates.filter((c) => !m.has(c.id));
    if (missing.length > candidates.length * 0.1) throw new Error(`ranking missing ${missing.length} candidates`);
    return candidates.map((c) => {
      const s = m.get(c.id);
      return s ? { id: c.id, score: round(clamp(Number(s.score), 0, 1)), reason: String(s.reason ?? '').slice(0, 80) } : { id: c.id, score: 0, reason: 'not scored by model' };
    });
  },
  local({ player, candidates }) {
    // A small fixed additive ensemble of decision stumps (GBDT-shaped).
    return candidates.map((c) => {
      let f = -0.4;
      f += c.sims.social > 0.55 ? 0.5 : c.sims.social > 0.4 ? 0.2 : -0.1;
      f += c.sims.gameplay > 0.5 ? 0.45 : c.sims.gameplay > 0.35 ? 0.15 : -0.2;
      f += c.sims.avatar > 0.5 ? 0.2 : 0;
      f += c.profile.region === player.region ? 0.3 : -0.15;
      f += c.profile.age_band === player.age_band ? 0.15 : 0;
      f += Math.abs(c.profile.level - player.level) < 20 ? 0.15 : -0.05;
      f += c.profile.friends > 8 ? 0.1 : 0;
      f += c.sources.length > 1 ? 0.1 : 0;
      return { id: c.id, score: round(1 / (1 + Math.exp(-2 * f))), reason: 'local GBDT stumps' };
    });
  },
};

// ---------------------------------------------------------------- model_4
const propagate = {
  prompt({ references, players }) {
    return `TASK: semi-supervised ratio propagation (model_4). Act as a label-propagation algorithm.
Experts tuned recommendation ratio settings for a few REFERENCE players. For every other player in the cohort,
infer how strongly each reference's settings should apply, based on preference similarity (use the given per-reference
similarities and the profiles). Output a weight distribution over reference ids (non-negative, summing to 1) and a
confidence in [0,1]: high when the player clearly resembles one reference, low when the player resembles none of them
or sits between references with conflicting settings.

REFERENCES:
${references.map((r) => JSON.stringify({ ...compactPlayer(r.profile), ratios_summary: r.summary })).join('\n')}

PLAYERS TO LABEL (sim_to_refs = overall preference similarity in [0,1] to each reference):
${players.map((p) => JSON.stringify({ ...compactPlayer(p.profile), sim_to_refs: p.simToRefs })).join('\n')}

Return JSON: {"assignments":[{"id":"P001","weights":{"<refId>":1.0},"confidence":0.0}, ...]} with one entry per player to label.`;
  },
  validate(raw, { references, players }) {
    if (!Array.isArray(raw?.assignments)) throw new Error('assignments must be an array');
    const refIds = references.map((r) => r.id);
    const m = new Map(raw.assignments.filter((a) => a && typeof a.id === 'string').map((a) => [a.id, a]));
    const missing = players.filter((p) => !m.has(p.id));
    if (missing.length) throw new Error(`propagation missing ${missing.length} players`);
    return players.map((p) => {
      const a = m.get(p.id);
      const w = refIds.map((r) => Math.max(0, Number(a.weights?.[r]) || 0));
      const s = w.reduce((x, y) => x + y, 0);
      const weights = Object.fromEntries(refIds.map((r, i) => [r, round(s ? w[i] / s : 1 / refIds.length)]));
      return { id: p.id, weights, confidence: round(clamp(Number(a.confidence) || 0, 0, 1)) };
    });
  },
  local({ references, players }) {
    // Similarity-graph label propagation: soft weights from sharpened similarities; confidence from margin × closeness.
    return players.map((p) => {
      const ids = references.map((r) => r.id);
      const sims = ids.map((r) => p.simToRefs[r]);
      const ex = sims.map((s) => Math.exp(12 * s));
      const z = ex.reduce((a, b) => a + b, 0);
      const w = ex.map((e) => e / z);
      const sorted = [...w].sort((a, b) => b - a);
      const margin = sorted[0] - (sorted[1] ?? 0);
      const conf = clamp((ids.length > 1 ? 0.5 * margin + 0.5 : 0.6) * (0.4 + Math.max(...sims)), 0, 1);
      return { id: p.id, weights: Object.fromEntries(ids.map((r, i) => [r, round(w[i])])), confidence: round(conf) };
    });
  },
};

// ---------------------------------------------------------------- model_5
const active_select = {
  prompt({ players, k }) {
    return `TASK: active learning query selection (model_5). Act as an active learning algorithm (uncertainty sampling with
diversity). Each player below received recommendation ratios propagated from expert-tuned reference players.
Pick the ${k} players whose propagated assignment is most uncertain and whose expert review would most improve the cohort:
low confidence, weight split across references with conflicting settings, and recommendation sets that look
inconsistent with the player's profile. Prefer a spread of different kinds of players rather than near-duplicates.

PLAYERS:
${players.map((p) => JSON.stringify(p)).join('\n')}

Return JSON: {"uncertain":[{"id":"P001","uncertainty":0.0,"reason":"max 15 words"}, ...]} with exactly ${k} entries, uncertainty in [0,1].`;
  },
  validate(raw, { players, k }) {
    if (!Array.isArray(raw?.uncertain)) throw new Error('uncertain must be an array');
    const valid = new Set(players.map((p) => p.id));
    const seen = new Set();
    const out = [];
    for (const u of raw.uncertain) {
      if (!u || !valid.has(u.id) || seen.has(u.id)) continue;
      seen.add(u.id);
      out.push({ id: u.id, uncertainty: round(clamp(Number(u.uncertainty) || 0, 0, 1)), reason: String(u.reason ?? '').slice(0, 140) });
    }
    if (!out.length) throw new Error('no valid uncertain players');
    return out.slice(0, k);
  },
  local({ players, k }) {
    // Least-confidence + weight-entropy sampling.
    return players
      .map((p) => {
        const w = Object.values(p.weights);
        const ent = w.length > 1 ? -w.reduce((a, x) => (x > 0 ? a + x * Math.log(x) : a), 0) / Math.log(w.length) : 0;
        return { id: p.id, uncertainty: round(0.7 * (1 - p.confidence) + 0.3 * ent), reason: `confidence ${p.confidence}, weight entropy ${round(ent, 2)}` };
      })
      .sort((a, b) => b.uncertainty - a.uncertainty)
      .slice(0, k);
  },
};

export const TASKS = { graph_embedding, visual_embedding, rank, propagate, active_select };
export { VISUAL_AXES, mean };
