// Shared embedding space for model_2 and model_6: semantic-differential (SD) scales as used in Kansei engineering.
// Each text or image is mapped to a vector of ratings in [-1, 1], one per axis (negative = left pole, positive = right pole).
export const AXES: [string, string][] = [
  ['calm', 'sporty'],
  ['economical', 'luxurious'],
  ['classic', 'modern'],
  ['gentle', 'aggressive'],
  ['boxy', 'sleek'],
  ['traditional', 'futuristic'],
  ['refined', 'rugged'],
  ['serious', 'playful'],
  ['subtle', 'bold'],
  ['compact', 'spacious'],
  ['utilitarian', 'elegant'],
  ['weak', 'powerful'],
  ['cool', 'warm'],
  ['simple', 'complex'],
  ['intimidating', 'friendly'],
  ['static', 'dynamic'],
];

export const AXIS_TEXT = AXES.map(([a, b], i) => `${i}: ${a} (-1) ... ${b} (+1)`).join('\n');

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function checkVector(v: unknown): number[] {
  if (!Array.isArray(v) || v.length !== AXES.length) throw new Error(`vector must have ${AXES.length} numbers`);
  return v.map((x) => {
    const n = Number(x);
    if (!Number.isFinite(n)) throw new Error('vector contains non-numbers');
    return Math.max(-1, Math.min(1, n));
  });
}
