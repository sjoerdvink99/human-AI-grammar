// The shared action representation used to translate between motion and language.
// action_embedding: a vector of non-negative weights over ACTIONS (sums to 1).

export const ACTIONS = [
  { name: 'approach', gloss: 'moves toward the other' },
  { name: 'chase', gloss: 'pursues the other quickly while the other runs' },
  { name: 'flee', gloss: 'runs away from the other' },
  { name: 'follow', gloss: 'trails behind the other at a steady distance' },
  { name: 'lead', gloss: 'walks ahead, guiding the other along' },
  { name: 'circle', gloss: 'moves around the other' },
  { name: 'greet', gloss: 'comes close briefly and pauses' },
  { name: 'hug', gloss: 'closes in and stays together' },
  { name: 'attack', gloss: 'rushes at the other and strikes' },
  { name: 'push', gloss: 'drives the other away by contact' },
  { name: 'leave', gloss: 'walks away calmly' },
  { name: 'wander', gloss: 'moves around aimlessly, ignoring the other' },
  { name: 'wait', gloss: 'stays mostly still' },
] as const;

export type ActionName = (typeof ACTIONS)[number]['name'];
export const ACTION_NAMES: string[] = ACTIONS.map((a) => a.name);
export const DIM = ACTIONS.length;

export type ActionVector = number[];

export function normalize(v: number[]): ActionVector {
  const clean = v.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const s = clean.reduce((a, b) => a + b, 0);
  if (s === 0) return clean.map(() => 1 / clean.length);
  return clean.map((x) => x / s);
}

/** Build a vector from a {name: weight} map; unknown names are ignored. */
export function vectorFromWeights(weights: Record<string, unknown>): ActionVector {
  const v = ACTION_NAMES.map((n) => {
    const w = Number(weights[n]);
    return Number.isFinite(w) && w > 0 ? w : 0;
  });
  return normalize(v);
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function topActions(v: ActionVector, k = 3): { name: string; weight: number }[] {
  return v
    .map((w, i) => ({ name: ACTION_NAMES[i], weight: w }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, k);
}

function proto(parts: Record<string, number>): ActionVector {
  return vectorFromWeights(parts);
}

/** Library of known action vectors: one per pure action plus common blends. */
export const ACTION_LIBRARY: { name: string; vector: ActionVector }[] = [
  ...ACTION_NAMES.map((n) => ({ name: n, vector: proto({ [n]: 1 }) })),
  { name: 'approach then greet', vector: proto({ approach: 0.6, greet: 0.4 }) },
  { name: 'approach then hug', vector: proto({ approach: 0.5, hug: 0.5 }) },
  { name: 'chase and attack', vector: proto({ chase: 0.6, attack: 0.4 }) },
  { name: 'flee from attack', vector: proto({ flee: 0.7, attack: 0.3 }) },
  { name: 'push away and leave', vector: proto({ push: 0.6, leave: 0.4 }) },
  { name: 'lead and follow', vector: proto({ lead: 0.5, follow: 0.5 }) },
  { name: 'circle and wait', vector: proto({ circle: 0.6, wait: 0.4 }) },
  { name: 'greet then leave', vector: proto({ greet: 0.5, leave: 0.5 }) },
  { name: 'wander and approach', vector: proto({ wander: 0.5, approach: 0.5 }) },
];

export interface NearestAction {
  name: string;
  vector: ActionVector;
  similarity: number;
}

/** tool match: nearest_actions — the known action vectors closest to an embedding. */
export function matchActions(embedding: ActionVector, k = 3): NearestAction[] {
  return ACTION_LIBRARY.map((a) => ({ ...a, similarity: cosine(embedding, a.vector) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, k);
}

/** tool compose: combine the nearest action vectors (similarity-weighted) into action_embedding. */
export function blendActions(nearest: NearestAction[]): ActionVector {
  const acc = new Array(DIM).fill(0);
  for (const n of nearest) {
    const w = Math.max(0, n.similarity);
    n.vector.forEach((x, i) => (acc[i] += w * x));
  }
  return normalize(acc);
}
