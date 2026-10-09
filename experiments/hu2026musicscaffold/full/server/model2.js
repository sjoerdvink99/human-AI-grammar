// @ts-check
// model_2 match — lightweight retrieval model.
// Embeds attributes and patterns into the same feature space and retrieves by cosine similarity.
import { GENRES, MODES, RHYTHMS, TIME_SIGNATURES } from './schema.js';

// Genres that sound related share some weight, so e.g. "ballad" can still retrieve slow pop.
const GENRE_NEIGHBOURS = {
  pop: ['ballad', 'electronic', 'rock'], ballad: ['pop', 'folk', 'cinematic'], rock: ['pop', 'funk'],
  'hip-hop': ['lo-fi', 'funk', 'reggae'], electronic: ['pop', 'chiptune'], 'lo-fi': ['hip-hop', 'jazz'],
  jazz: ['lo-fi', 'funk'], folk: ['ballad', 'pop'], cinematic: ['ballad', 'electronic'],
  funk: ['hip-hop', 'jazz', 'rock'], reggae: ['hip-hop', 'funk'], chiptune: ['electronic', 'pop'],
};

/** @param {{genre:string, mode:string, tempo:number, rhythm:string, energy:number, timeSignature:string}} x */
export function embed(x) {
  const v = [];
  for (const g of GENRES) v.push(g === x.genre ? 2 : (GENRE_NEIGHBOURS[x.genre] || []).includes(g) ? 0.6 : 0);
  for (const m of MODES) v.push(m === x.mode ? 1.2 : 0);
  for (const r of RHYTHMS) v.push(r === x.rhythm ? 1 : 0);
  for (const t of TIME_SIGNATURES) v.push(t === x.timeSignature ? 1.5 : 0);
  v.push((x.tempo - 60) / 120 * 2); // tempo, scaled
  v.push((x.energy - 1) / 4 * 2); // energy, scaled
  v.push(1); // bias so the slow/quiet end still has a direction
  return v;
}

const cosine = (a, b) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return dot / (Math.sqrt(na * nb) || 1);
};

/**
 * @param {import('./schema.js').Attributes} attributes
 * @param {import('./patterns.js').Pattern[]} patterns
 * @returns {{ matched: import('./patterns.js').Pattern, ranking: { id: string, name: string, score: number }[] }}
 */
export function matchPattern(attributes, patterns) {
  const q = embed(attributes);
  const ranking = patterns
    .map((p) => ({ id: p.id, name: p.name, score: Math.round(cosine(q, embed(p)) * 1000) / 1000 }))
    .sort((a, b) => b.score - a.score);
  const matched = patterns.find((p) => p.id === ranking[0].id);
  if (!matched) throw new Error('no patterns available');
  return { matched, ranking: ranking.slice(0, 5) };
}
