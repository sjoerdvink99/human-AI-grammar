// Deterministic tool steps shared by the browser and the server.
// tool_2 select  — rule-based gaze and hand-object event detector
// tool_3 match   — cosine similarity memory retrieval

/** Fixed dimensions of object_embedding (model_3 scores each 0..1). */
export const EMBEDDING_DIMS = [
  'container', 'tool_or_utensil', 'food_or_ingredient', 'electronic_device', 'textile_or_soft',
  'paper_or_document', 'furniture_or_fixture', 'personal_item', 'plant_or_organic',
  'red', 'orange_or_yellow', 'green', 'blue_or_purple', 'white_or_light', 'black_or_dark', 'metallic_or_reflective',
  'transparent', 'small_handheld', 'large', 'elongated', 'round', 'flat', 'has_text_or_label', 'fragile',
];

export const GAZE_RULES = {
  lookDwellMs: 1500,      // continuous fixation inside one object -> "look"
  handleHoldMs: 600,      // press-and-hold inside one object -> "handle"
  speechWindowMs: 3000,   // an utterance while gazing at an object -> "speech"
  cooldownMs: 12000,      // same object + type is not re-triggered within this window
  bboxPadding: 0.02,
};

export function insideBox(p, bbox, pad = 0) {
  const [x, y, w, h] = bbox;
  return p.x >= x - pad && p.x <= x + w + pad && p.y >= y - pad && p.y <= y + h + pad;
}

/** Smallest detection containing the point (smallest = most specific object). */
export function objectAt(p, detections, pad = GAZE_RULES.bboxPadding) {
  let best = null;
  for (const d of detections) {
    if (!insideBox(p, d.bbox, pad)) continue;
    if (!best || d.bbox[2] * d.bbox[3] < best.bbox[2] * best.bbox[3]) best = d;
  }
  return best;
}

/**
 * tool_2 select: gaze_points* + object_detections* + user_instruction -> attention_event | null
 * @param {object} input
 * @param {{x:number,y:number,t:number,down?:boolean}[]} input.gazePoints  normalised, oldest first
 * @param {{id:string,label:string,bbox:number[]}[]} input.detections
 * @param {{text:string,t:number}|null} input.userInstruction
 * @param {Record<string,number>} input.lastFired  key `${type}:${object_id}` -> time
 * @param {number} input.now
 */
export function detectAttentionEvent({ gazePoints, detections, userInstruction, lastFired = {}, now }) {
  if (!gazePoints.length || !detections.length) return null;
  const R = GAZE_RULES;
  const latest = gazePoints[gazePoints.length - 1];
  const target = objectAt(latest, detections);
  const cooled = (type, id) => !lastFired[`${type}:${id}`] || now - lastFired[`${type}:${id}`] > R.cooldownMs;
  const make = (type, d, duration) => ({
    type, object_id: d.id, label: d.label, bbox: d.bbox, duration_ms: Math.round(duration), t: now,
    gaze: { x: latest.x, y: latest.y },
  });

  // speech: a fresh utterance while the gaze is on an object
  if (userInstruction && now - userInstruction.t < R.speechWindowMs && userInstruction.t > (lastFired.__speech || 0)) {
    const d = target || objectAt(gazeNear(gazePoints, userInstruction.t), detections);
    if (d) return make('speech', d, 0);
  }
  if (!target) return null;

  // Walk back while the samples stay on the same object
  let dwellStart = latest.t;
  for (let i = gazePoints.length - 1; i >= 0; i--) {
    const g = gazePoints[i];
    if (objectAt(g, detections)?.id !== target.id) break;
    dwellStart = g.t;
  }
  // handle: pointer held down continuously on the object
  if (latest.down) {
    let start = latest.t;
    for (let i = gazePoints.length - 1; i >= 0; i--) {
      const g = gazePoints[i];
      if (!g.down || objectAt(g, detections)?.id !== target.id) break;
      start = g.t;
    }
    if (latest.t - start >= R.handleHoldMs && cooled('handle', target.id)) return make('handle', target, latest.t - start);
  }
  if (latest.t - dwellStart >= R.lookDwellMs && cooled('look', target.id)) return make('look', target, latest.t - dwellStart);
  return null;
}

function gazeNear(points, t) {
  let best = points[0];
  for (const p of points) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
  return best;
}

export function cosineSimilarity(a, b) {
  if (!a?.length || a.length !== b?.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export const MATCH_THRESHOLD = 0.85;

/**
 * tool_3 match: object_embedding + object_cards* -> memory_match
 * Returns the most similar remembered object, or card_id null if none passes the threshold.
 */
export function matchMemory(embedding, cards, threshold = MATCH_THRESHOLD) {
  const ranked = cards
    .filter((c) => Array.isArray(c.embedding) && c.embedding.length === embedding.length)
    .map((c) => ({ card: c, similarity: cosineSimilarity(embedding, c.embedding) }))
    .sort((x, y) => y.similarity - x.similarity);
  const top = ranked[0];
  const candidates = ranked.slice(0, 3).map((r) => ({ card_id: r.card.id, label: r.card.label, similarity: round(r.similarity) }));
  if (!top || top.similarity < threshold) {
    return { card_id: null, label: null, similarity: top ? round(top.similarity) : 0, threshold, candidates, card: null };
  }
  return { card_id: top.card.id, label: top.card.label, similarity: round(top.similarity), threshold, candidates, card: top.card };
}

const round = (x) => Math.round(x * 1000) / 1000;
