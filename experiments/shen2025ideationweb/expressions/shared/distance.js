// [tool_2 evaluate] idea_vectors* -> computed_distance (evaluation numeric)
//
// Vectors are semantic-dimension scores in [0,1]. They are centred at 0.5 so that
// "neutral" dimensions do not dominate. Their cosine similarity is then mapped to a
// distance in [0,1]: 0 = same direction, 0.5 = unrelated, 1 = opposite.
export function cosineDistance(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) {
    throw new Error('Vectors must be non-empty arrays of equal length.');
  }
  const ca = a.map((x) => x - 0.5);
  const cb = b.map((x) => x - 0.5);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < ca.length; i++) {
    dot += ca[i] * cb[i];
    na += ca[i] * ca[i];
    nb += cb[i] * cb[i];
  }
  if (na === 0 || nb === 0) {
    // A fully neutral vector: fall back to normalised Euclidean distance.
    const d = Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length);
    return round(Math.min(1, d * 2));
  }
  const cos = dot / Math.sqrt(na * nb);
  return round((1 - Math.max(-1, Math.min(1, cos))) / 2);
}

function round(x) {
  return Math.round(x * 1000) / 1000;
}

/** Verbal band for a distance in [0,1]. */
export function distanceBand(d) {
  if (d == null) return 'unknown';
  if (d < 0.34) return 'near';
  if (d < 0.67) return 'medium';
  return 'far';
}
