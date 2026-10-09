// Processes 2 and 3, [tool_2 modify]: (tags_1 + tag_feedback_1 + tags_2) -> tags_1.
// Merges a participant's new tags and their feedback on existing tags into the shared tag set.
export const normaliseTag = (t) => String(t).toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ').replace(/\s+/g, ' ').trim();

export const REMOVE_FLAGS = 2; // tags flagged as not fitting by this many participants are removed
export const REMOVE_MEAN = 2; // ... or with a mean rating below this after at least 3 ratings

export function tagStatus(tag) {
  if (tag.flags.length >= REMOVE_FLAGS) return 'removed';
  if (tag.ratings.length >= 3 && mean(tag.ratings.map((r) => r.rating)) < REMOVE_MEAN) return 'removed';
  return 'active';
}
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

/**
 * @param tags      all tags (mutated)
 * @param input     { kind, item_id, participant, new_tags: string[] (tags_1 and tags_2 entered),
 *                    feedback: [{tag_id, rating?:1-5, flag?:bool}] }
 * @param newId     id factory
 * @returns { tags: tags for this item, feedback: feedback records created }
 */
export function mergeTags(tags, input, newId) {
  const { kind, item_id, participant } = input;
  const now = new Date().toISOString();
  const feedbackRecords = [];
  for (const f of input.feedback || []) {
    const tag = tags.find((t) => t.id === f.tag_id && t.item_id === item_id && t.kind === kind);
    if (!tag || tag.created_by === participant) continue; // participants do not judge their own tags
    tag.ratings = tag.ratings.filter((r) => r.participant !== participant);
    tag.flags = tag.flags.filter((p) => p !== participant);
    const rec = { tag_id: tag.id, kind, item_id, participant, at: now };
    if (Number(f.rating) >= 1 && Number(f.rating) <= 5) { rec.rating = Math.round(Number(f.rating)); tag.ratings.push({ participant, rating: rec.rating }); }
    if (f.flag) { rec.flag = true; tag.flags.push(participant); }
    feedbackRecords.push(rec);
  }
  const seen = new Set();
  for (const raw of input.new_tags || []) {
    const text = normaliseTag(raw);
    if (!text || text.length > 40 || seen.has(text)) continue;
    seen.add(text);
    const existing = tags.find((t) => t.item_id === item_id && t.kind === kind && t.text === text);
    if (existing) {
      if (existing.created_by !== participant && !existing.endorsed_by.includes(participant)) existing.endorsed_by.push(participant);
    } else {
      tags.push({ id: newId('tag'), kind, item_id, text, created_by: participant, endorsed_by: [], ratings: [], flags: [], status: 'active', at: now });
    }
  }
  for (const t of tags) if (t.item_id === item_id && t.kind === kind) t.status = tagStatus(t);
  return { tags: tags.filter((t) => t.item_id === item_id && t.kind === kind), feedback: feedbackRecords };
}

/** Summary of active tags per kind, with how often each text occurs (input to process 4). */
export function tagSummary(tags, kind) {
  const counts = new Map();
  for (const t of tags) {
    if (t.kind !== kind || t.status !== 'active') continue;
    const c = counts.get(t.text) || { text: t.text, items: new Set(), support: 0 };
    c.items.add(t.item_id);
    c.support += 1 + t.endorsed_by.length;
    counts.set(t.text, c);
  }
  return [...counts.values()].map((c) => ({ text: c.text, items: c.items.size, support: c.support }))
    .sort((a, b) => b.support - a.support || a.text.localeCompare(b.text));
}
