// Client-side application state, named after the design's identifiers.
export const CHANNELS = ['social', 'gameplay', 'avatar', 'baseline'];
export const CH_COLOR = { social: '#5b8def', gameplay: '#e0a23a', avatar: '#b35ed6', baseline: '#3fae8f' };
export const TIER_COLOR = { high: '#2f6fde', mid: '#8fb0ea', low: '#d5dfef' };

export const store = {
  players: [], // player_preferences_1
  byId: new Map(),
  projections: [], // preference_projections_1*
  adjacency: {},
  playerGroup: new Set(), // player_group_1
  representatives: new Set(), // representatives_1
  // tuning session (process 2, or P3.7–3.13 when mode === 'uncertain')
  tuning: null, // { mode, playerId (selected_player_1 / uncertain_player_1), candidatePools, ratioSettings, rounds: [] , running }
  referenceRatios: [], // reference_ratios_1
  propagationRounds: [],
  uncertainIds: new Set(),
  colorBy: 'top_mode',
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
}
export function emit(what) {
  for (const fn of listeners) fn(what);
}

export async function api(path, body, method) {
  const res = await fetch(path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}

export function topMode(p) {
  return Object.entries(p)
    .filter(([k]) => k.startsWith('share_'))
    .sort((a, b) => b[1] - a[1])[0][0]
    .slice(6);
}

export const avatar = (id, cls = 'av') => `<img class="${cls}" src="/attire/${id}.svg" alt="${id}">`;
export const fmt = (x, d = 2) => (x == null ? '–' : Number(x).toFixed(d));

const tip = () => document.getElementById('tooltip');
export function showTip(evt, html) {
  const t = tip();
  t.innerHTML = html;
  t.style.display = 'block';
  t.style.left = `${evt.clientX + 14}px`;
  t.style.top = `${evt.clientY + 10}px`;
}
export function hideTip() {
  tip().style.display = 'none';
}

export function playerTip(p) {
  return `${avatar(p.id)}<b>${p.id}</b> · lvl ${p.level} · ${p.region} · ${p.age_band}<br>favourite: ${topMode(p)} · friends ${p.friends}<br>win rate ${fmt(p.win_rate)}`;
}
