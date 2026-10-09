// The shared embedding space used by model_2 (text) and model_4 (images).
// No embedding endpoint is available, so the model scores each item 0–10 on these axes.
export const AXES = [
  'photographic realism',
  'painterly / traditional painting',
  'watercolor',
  'oil paint',
  'pencil or ink drawing',
  'anime / manga',
  'cartoon / comic',
  '3D render / CGI',
  'pixel art / retro game',
  'flat vector / minimal graphic',
  'abstract / geometric',
  'surreal / dreamlike',
  'fantasy / magical',
  'science fiction / futuristic',
  'cyberpunk / neon',
  'steampunk / victorian',
  'horror / dark',
  'cute / whimsical',
  'vintage / retro',
  'cinematic / dramatic lighting',
  'bright / vibrant colors',
  'muted / pastel colors',
  'monochrome',
  'high detail / intricate',
  'portrait / character focus',
  'animals / creatures',
  'landscape / nature',
  'architecture / cityscape',
  'interior / still life',
  'night / darkness',
  'warm color palette',
  'cool color palette',
] as const;

export const AXIS_COUNT = AXES.length;

/** Validate and normalise a model-produced axis vector. Throws if malformed. */
export function validateAxisVector(v: unknown): number[] {
  if (!Array.isArray(v) || v.length !== AXIS_COUNT) throw new Error(`embedding must have ${AXIS_COUNT} scores`);
  return v.map((x) => {
    const n = Number(x);
    if (!Number.isFinite(n)) throw new Error('embedding score is not a number');
    return Math.max(0, Math.min(10, n));
  });
}
