export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Validate a model probability map against the allowed keys and normalize to sum 1. */
export function normalizeScores(raw, keys) {
  const probs = raw && typeof raw === 'object' ? raw.probabilities ?? raw : null;
  if (!probs || typeof probs !== 'object') throw new Error('No probabilities');
  const lower = Object.fromEntries(Object.entries(probs).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
  const out = {};
  let sum = 0;
  for (const k of keys) {
    const v = Number(lower[k.toLowerCase()]);
    if (!Number.isFinite(v) || v < 0) throw new Error(`Missing or invalid probability for "${k}"`);
    out[k] = v;
    sum += v;
  }
  if (sum <= 0) throw new Error('Probabilities sum to zero');
  for (const k of keys) out[k] = out[k] / sum;
  return out;
}

/** [tool select]: arg-max over a score map (ties -> first key in given order). */
export function argmax(scores, keys) {
  let best = keys[0];
  for (const k of keys) if (scores[k] > scores[best]) best = k;
  return best;
}

export const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY || 4);
