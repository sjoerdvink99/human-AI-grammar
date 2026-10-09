// Deterministic tool steps that run on the server.

/** The 32 named dimensions of object_embedding (model_3 output). */
export const EMBEDDING_DIMS = [
  'electronic_device', 'kitchenware', 'food_or_drink', 'furniture', 'clothing_or_wearable', 'tool_or_hardware',
  'stationery_or_paper', 'plant_or_natural', 'container_or_packaging', 'personal_care', 'toy_or_leisure', 'medicine_or_health',
  'color_dark', 'color_light', 'color_warm', 'color_cool', 'colorful_multicolor',
  'material_metal', 'material_plastic', 'material_wood', 'material_glass_or_ceramic', 'material_fabric_or_paper',
  'size_small_handheld', 'size_large', 'shape_round', 'shape_rectangular', 'shape_elongated',
  'has_text_or_logo', 'has_screen', 'transparent', 'is_personal_belonging', 'is_perishable',
];

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const norm = (s) => String(s || '').toLowerCase().trim();
function labelsCompatible(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const wa = new Set(x.split(/\W+/).filter((w) => w.length > 2));
  return y.split(/\W+/).some((w) => wa.has(w));
}

/**
 * tool_3 match: (current_state, object_embedding, object_cards*) -> memory_match
 * Cosine similarity over embeddings; a label match adds a bonus. Threshold decides "matched".
 */
export function tool3Match(currentState, embedding, cards, { threshold = 0.9 } = {}) {
  const label = currentState?.focus_object?.label;
  const scored = cards
    .filter((c) => Array.isArray(c.embedding) && c.embedding.length)
    .map((c) => {
      const sim = cosine(embedding, c.embedding);
      const labelMatch = labelsCompatible(label, c.label) || labelsCompatible(label, c.name);
      return { card_id: c.id, label: c.label, name: c.name, similarity: +sim.toFixed(4), label_match: labelMatch, score: sim + (labelMatch ? 0.05 : 0) };
    })
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  const matched = !!best && best.score >= threshold;
  return {
    matched,
    card_id: matched ? best.card_id : null,
    similarity: best ? best.similarity : 0,
    card: matched ? cards.find((c) => c.id === best.card_id) : null,
    candidates: scored.slice(0, 3).map(({ score, ...r }) => r),
    threshold,
  };
}
