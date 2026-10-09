// Process 1: game_logs_1 + attire_images_1* → … → player_preferences_1 + preference_projections_1*
import {
  CATEGORIES,
  SOCIAL_AXES,
  STYLE_AXES,
  type Attire,
  type Dataset,
  type PipelineResult,
  type PlayerPreference,
  type PreferenceFeatures,
  type Projection,
  type SocialGraph,
} from "../shared/types.ts";
import { callModel } from "./model.ts";

const clamp01 = (x: unknown) => (typeof x === "number" && isFinite(x) ? Math.max(0, Math.min(1, x)) : NaN);

/** [tool_1 extract] game_logs → social_graphs* + preference_features */
export function extractGraphsAndFeatures(ds: Dataset): { social_graphs: SocialGraph[]; preference_features: PreferenceFeatures[] } {
  const players = [...new Set(ds.game_logs.map((l) => l.player_id))].sort();
  const attireById = new Map(ds.attire_images.map((a) => [a.id, a]));
  const edges = new Map<string, { w: number; kinds: Set<string> }>();
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const l of ds.game_logs) {
    if (l.event === "team_up" || l.event === "chat" || l.event === "gift") {
      const k = key(l.player_id, l.target_id);
      const e = edges.get(k) ?? { w: 0, kinds: new Set() };
      e.w += l.event === "gift" ? 2 : 1;
      e.kinds.add(l.event);
      edges.set(k, e);
    }
  }
  const social_graphs: SocialGraph[] = players.map((p) => {
    const links = [...edges.entries()]
      .filter(([k]) => k.split("|").includes(p))
      .map(([k, e]) => {
        const [a, b] = k.split("|");
        return { source: a, target: b, weight: e.w, kinds: [...e.kinds] };
      });
    const nodes = [...new Set([p, ...links.flatMap((l) => [l.source, l.target])])];
    // second-degree links among the ego's neighbours
    const nb = new Set(nodes);
    for (const [k, e] of edges) {
      const [a, b] = k.split("|");
      if (a !== p && b !== p && nb.has(a) && nb.has(b)) links.push({ source: a, target: b, weight: e.w, kinds: [...e.kinds] });
    }
    return { player_id: p, nodes, links };
  });

  const maxEvents = Math.max(...players.map((p) => ds.game_logs.filter((l) => l.player_id === p).length));
  const preference_features: PreferenceFeatures[] = players.map((p, i) => {
    const logs = ds.game_logs.filter((l) => l.player_id === p);
    const owned = [...new Set(logs.filter((l) => l.event === "purchase").map((l) => l.target_id))];
    const tried = [...new Set(logs.filter((l) => l.event === "try_on").map((l) => l.target_id))];
    const spend = logs.filter((l) => l.event === "purchase").reduce((s, l) => s + (attireById.get(l.target_id)?.price ?? 0), 0);
    const share = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as PreferenceFeatures["category_share"];
    const shop = logs.filter((l) => l.event === "purchase" || l.event === "try_on");
    for (const l of shop) share[attireById.get(l.target_id)!.category] += 1 / Math.max(1, shop.length);
    const friends = social_graphs[i].links.filter((l) => l.source === p || l.target === p).length;
    return {
      player_id: p,
      name: `Player ${p.slice(1)}`,
      level: 5 + (logs.length % 45),
      activity: +(logs.length / maxEvents).toFixed(3),
      spend,
      purchases: logs.filter((l) => l.event === "purchase").length,
      try_ons: logs.filter((l) => l.event === "try_on").length,
      friends,
      category_share: share,
      owned,
      tried,
    };
  });
  return { social_graphs, preference_features };
}

function validateVectors(raw: unknown, ids: string[], dims: number, what: string): Record<string, number[]> {
  const obj = (raw && typeof raw === "object" && "embeddings" in raw ? (raw as any).embeddings : raw) as Record<string, unknown>;
  if (!obj || typeof obj !== "object") throw new Error(`${what}: expected an object`);
  const out: Record<string, number[]> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const v = obj[id];
    if (!Array.isArray(v) || v.length !== dims || v.map(clamp01).some(isNaN)) missing.push(id);
    else out[id] = v.map(clamp01).map((x) => +x.toFixed(3));
  }
  if (missing.length) throw new Error(`${what}: invalid or missing vectors for ${missing.slice(0, 8).join(", ")}`);
  return out;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** [model_1 translate]~ social_graphs* → social_embeddings* */
export async function embedSocialGraphs(graphs: SocialGraph[]): Promise<Record<string, number[]>> {
  const compact = graphs.map((g) => ({
    player: g.player_id,
    ties: g.links
      .filter((l) => l.source === g.player_id || l.target === g.player_id)
      .map((l) => `${l.source === g.player_id ? l.target : l.source}:${l.weight}:${l.kinds.join("/")}`),
    neighbour_ties: g.links.filter((l) => l.source !== g.player_id && l.target !== g.player_id).length,
  }));
  const ids = graphs.map((g) => g.player_id);
  return withRetry(async () => {
    const raw = await callModel({
      role: "model_1 translate",
      system: "You are a graph-embedding component in a game analytics pipeline. You output only JSON.",
      prompt: `Each entry below is a player's ego network from an online game. "ties" lists neighbour:weight:interaction-kinds (team_up, chat, gift; gifts weigh 2). "neighbour_ties" counts links among the player's neighbours.

Translate every ego network into an 8-dimensional social embedding with values in [0,1], one per axis, in this order:
${SOCIAL_AXES.map((a, i) => `${i}. ${a}`).join("\n")}
(hub = many strong ties; bridge = ties into otherwise separate groups; gifter/receiver = gift behaviour; team = team_up share; chat = chat share; loyalty = concentration on few repeated partners; reach = breadth of distinct partners).
Judge every value relative to the whole population so the embeddings are comparable.

Networks:
${JSON.stringify(compact)}

Return JSON only: {"embeddings": {"<player id>": [8 numbers], ...}} with an entry for every one of the ${ids.length} players.`,
    });
    return validateVectors(raw, ids, SOCIAL_AXES.length, "social_embeddings");
  });
}

/** [model_2 translate]~ attire_images* → avatar_embeddings* (the model reads each image's SVG source) */
export async function embedAttireImages(images: Attire[]): Promise<Record<string, number[]>> {
  const ids = images.map((a) => a.id);
  return withRetry(async () => {
    const raw = await callModel({
      role: "model_2 translate",
      system: "You are a visual style-embedding component for game avatar attire. You output only JSON.",
      prompt: `Below are avatar attire images given as SVG source, each with its id and garment category. Look at the colours, shapes and decorative motifs each image draws.

Translate every image into an 8-dimensional style embedding with values in [0,1], in this order:
${STYLE_AXES.map((a, i) => `${i}. ${a}`).join("\n")}
Similar-looking items must get similar vectors.

Images:
${images.map((a) => `--- ${a.id} (${a.category})\n${a.svg}`).join("\n")}

Return JSON only: {"embeddings": {"<attire id>": [8 numbers], ...}} with an entry for every one of the ${ids.length} images.`,
    });
    return validateVectors(raw, ids, STYLE_AXES.length, "avatar_embeddings");
  });
}

/** [tool_1 compose] social_embeddings* + avatar_embeddings* + preference_features → player_preferences */
export function composePlayerPreferences(
  features: PreferenceFeatures[],
  social: Record<string, number[]>,
  avatar: Record<string, number[]>,
): PlayerPreference[] {
  return features.map((f) => {
    const items = [...f.owned.map((id) => ({ id, w: 2 })), ...f.tried.map((id) => ({ id, w: 1 }))];
    const taste = new Array(STYLE_AXES.length).fill(0);
    let tw = 0;
    for (const { id, w } of items) {
      avatar[id]?.forEach((v, i) => (taste[i] += v * w));
      tw += w;
    }
    return { ...f, social: social[f.player_id], taste: taste.map((v) => +(v / Math.max(1, tw)).toFixed(3)) };
  });
}

function pca2(rows: number[][]): [number, number][] {
  const n = rows.length;
  const d = rows[0].length;
  const mean = new Array(d).fill(0);
  rows.forEach((r) => r.forEach((v, j) => (mean[j] += v / n)));
  const sd = new Array(d).fill(0);
  rows.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / n)));
  const X = rows.map((r) => r.map((v, j) => (v - mean[j]) / (Math.sqrt(sd[j]) || 1)));
  const C = Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) => X.reduce((s, r) => s + r[a] * r[b], 0) / n));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: d }, (_, i) => Math.sin(i + 1 + c));
    for (let it = 0; it < 200; it++) {
      let w = C.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      for (const p of comps) {
        const dot = w.reduce((s, x, j) => s + x * p[j], 0);
        w = w.map((x, j) => x - dot * p[j]);
      }
      const norm = Math.hypot(...w) || 1;
      v = w.map((x) => x / norm);
    }
    comps.push(v);
  }
  return X.map((r) => [comps[0], comps[1]].map((p) => r.reduce((s, x, j) => s + x * p[j], 0)) as [number, number]);
}

/** [tool_2 translate] player_preferences → preference_projections* (three PCA views) */
export function projectPreferences(prefs: PlayerPreference[]): Projection[] {
  const behaviour = (p: PlayerPreference) => [p.activity, p.spend / 5000, p.purchases / 20, p.try_ons / 20, ...Object.values(p.category_share)];
  const views: [string, (p: PlayerPreference) => number[]][] = [
    ["Social", (p) => p.social],
    ["Attire taste", (p) => p.taste],
    ["Combined", (p) => [...p.social, ...p.taste, ...behaviour(p)]],
  ];
  return views.map(([name, f]) => {
    const xy = pca2(prefs.map(f));
    return { name, points: prefs.map((p, i) => ({ player_id: p.player_id, x: +xy[i][0].toFixed(4), y: +xy[i][1].toFixed(4) })) };
  });
}

export type Progress = (step: string, status: "running" | "done" | "error", detail?: string) => void;

export async function runProcess1(ds: Dataset, progress: Progress): Promise<PipelineResult> {
  progress("tool_1 extract", "running");
  const { social_graphs, preference_features } = extractGraphsAndFeatures(ds);
  progress("tool_1 extract", "done", `${social_graphs.length} ego networks`);

  progress("model_1 translate", "running");
  progress("model_2 translate", "running");
  // The two translations are independent, so run them concurrently.
  const [social_embeddings, avatar_embeddings] = await Promise.all([
    embedSocialGraphs(social_graphs).then(
      (v) => (progress("model_1 translate", "done"), v),
      (e) => (progress("model_1 translate", "error", String(e.message ?? e)), Promise.reject(e)),
    ),
    embedAttireImages(ds.attire_images).then(
      (v) => (progress("model_2 translate", "done"), v),
      (e) => (progress("model_2 translate", "error", String(e.message ?? e)), Promise.reject(e)),
    ),
  ]);

  progress("tool_1 compose", "running");
  const player_preferences = composePlayerPreferences(preference_features, social_embeddings, avatar_embeddings);
  progress("tool_1 compose", "done");
  progress("tool_2 translate", "running");
  const preference_projections = projectPreferences(player_preferences);
  progress("tool_2 translate", "done");
  return { social_graphs, preference_features, social_embeddings, avatar_embeddings, player_preferences, preference_projections };
}
