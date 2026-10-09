// Validation of generative/model outputs, enforced where each representation is produced.
import { EFFECT_IDS } from './effects.mjs';

export const ENTITY_KINDS = ['mark', 'axis', 'label', 'legend', 'title', 'region', 'object', 'text', 'other'];

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

export function tokens(text) {
  return str(text).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s.%-]/gu, ' ')
    .split(/\s+/).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean);
}

/** r3: entities extracted from figure + narration. */
export function validateEntities(raw) {
  const list = Array.isArray(raw) ? raw : raw?.entities;
  if (!Array.isArray(list) || list.length === 0) throw new Error('expected a non-empty "entities" array');
  const seen = new Set();
  const out = [];
  for (const e of list) {
    const name = str(e?.name);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const kind = ENTITY_KINDS.includes(str(e.kind).toLowerCase()) ? str(e.kind).toLowerCase() : 'other';
    const aliases = Array.isArray(e.aliases) ? [...new Set(e.aliases.map(str).filter(Boolean))].slice(0, 8) : [];
    out.push({ id: `e${out.length + 1}`, name, kind, description: str(e.description), value: str(e.value), aliases });
  }
  if (!out.length) throw new Error('no valid entities (each needs a name)');
  return out.slice(0, 40);
}

/** r4: one effect per entity, chosen from the fixed library. */
export function validateEffectChoices(raw, entities) {
  const list = Array.isArray(raw) ? raw : raw?.choices;
  if (!Array.isArray(list)) throw new Error('expected a "choices" array');
  const ids = new Set(entities.map((e) => e.id));
  const byId = new Map();
  for (const c of list) {
    const id = str(c?.entityId);
    const effect = str(c?.effect).toLowerCase();
    if (!ids.has(id) || !EFFECT_IDS.includes(effect)) continue;
    if (!byId.has(id)) byId.set(id, { entityId: id, effect, reason: str(c.reason) });
  }
  // every entity gets a choice; fall back to highlight
  return entities.map((e) => byId.get(e.id) || { entityId: e.id, effect: 'highlight', reason: 'default (model gave no valid choice)' });
}

/**
 * r5: narration segments. Must stay faithful to the narration: in order, and covering
 * most of its words (light rephrasing for speech is allowed).
 */
export function validateSegments(raw, narration) {
  const list = Array.isArray(raw) ? raw : raw?.segments;
  if (!Array.isArray(list) || list.length === 0) throw new Error('expected a non-empty "segments" array');
  const texts = list.map((s) => str(typeof s === 'string' ? s : s?.text)).filter(Boolean);
  if (!texts.length) throw new Error('all segments were empty');
  const src = tokens(narration);
  const segTok = new Set(tokens(texts.join(' ')));
  if (src.length) {
    const covered = src.filter((w) => segTok.has(w)).length / src.length;
    if (covered < 0.7) throw new Error(`segments cover only ${Math.round(covered * 100)}% of narration words; keep the original wording`);
  }
  return texts.slice(0, 60).map((text, i) => ({ id: `s${i + 1}`, text }));
}

/** r7: one normalized box (or null) per segment, from pixel boxes. */
export function validateRegions(raw, segments, width, height) {
  const list = Array.isArray(raw) ? raw : raw?.regions;
  if (!Array.isArray(list)) throw new Error('expected a "regions" array');
  const byId = new Map();
  for (const r of list) {
    const id = str(r?.segmentId);
    const b = r?.box;
    if (!id || byId.has(id)) continue;
    if (!b || [b.x, b.y, b.w, b.h].some((v) => typeof v !== 'number' || !isFinite(v))) { byId.set(id, null); continue; }
    byId.set(id, normalizeBox(b, width, height));
  }
  return segments.map((s) => ({ segmentId: s.id, box: byId.get(s.id) ?? null }));
}

export function normalizeBox(b, width, height) {
  let x = b.x / width, y = b.y / height, w = b.w / width, h = b.h / height;
  x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y));
  w = Math.max(0.01, Math.min(1 - x, w)); h = Math.max(0.01, Math.min(1 - y, h));
  if (1 - x < 0.01) { x = 0.99; w = 0.01; }
  if (1 - y < 0.01) { y = 0.99; h = 0.01; }
  const r = (v) => Math.round(v * 10000) / 10000;
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}
