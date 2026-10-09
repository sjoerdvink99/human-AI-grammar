// Processes 2 and 3 (Label robot images / voices):
//   [human assign] new tags, [human evaluate] ratings + flags on existing tags,
//   [tool_2 modify] apply feedback, remove tags with ≥2 flags, stop at N participants.
import crypto from 'node:crypto';
import type { Robot, TagChain, TagFeedback, TagModality } from '../shared/types.ts';
import { getDB, save } from './store.ts';

const FLAGS_TO_REMOVE = 2;

const key = (m: TagModality, id: string) => `${m}:${id}`;

/** Items available for labelling: all robot images, or the voices_1 of robots whose matching is done. */
export function labelItems(m: TagModality): Robot[] {
  const db = getDB();
  return m === 'image' ? db.robots : db.robots.filter((r) => db.matchChains[r.id]?.done && db.matchChains[r.id]?.finalVoiceUrl);
}

export function chainFor(m: TagModality, itemId: string): TagChain {
  const db = getDB();
  const k = key(m, itemId);
  db.tagChains[k] ??= { itemId, modality: m, tags: [], participants: [], done: false };
  return db.tagChains[k];
}

export function nextTagTask(m: TagModality, participant: string) {
  const db = getDB();
  const items = labelItems(m)
    .map((r) => ({ robot: r, chain: chainFor(m, r.id) }))
    .filter(({ chain }) => !chain.done && !chain.participants.includes(participant));
  if (!items.length) return null;
  items.sort((a, b) => a.chain.participants.length - b.chain.participants.length);
  const { robot, chain } = items[0];
  return {
    robot,
    voiceUrl: m === 'voice' ? db.matchChains[robot.id].finalVoiceUrl ?? null : null,
    modality: m,
    tags: chain.tags.filter((t) => !t.removed).map((t) => ({ id: t.id, text: t.text })),
    participants: chain.participants.length,
    target: db.settings.tagParticipantsTarget,
  };
}

export const normalizeTag = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

/** [tool_2 modify]: image_tags_2 + image_tag_feedback_1 → image_tags_1 (same for voices). */
export function applyTagSubmission(
  m: TagModality,
  itemId: string,
  participant: string,
  feedback: TagFeedback[],
  newTags: string[],
): TagChain {
  const db = getDB();
  const chain = chainFor(m, itemId);
  if (chain.done) throw new Error('this item already has enough annotations');
  if (chain.participants.includes(participant)) throw new Error('already annotated');
  for (const f of feedback) {
    const tag = chain.tags.find((t) => t.id === f.tagId);
    if (!tag || tag.removed) continue;
    if (f.rating != null) tag.ratings.push(Math.min(5, Math.max(1, Math.round(f.rating))));
    if (f.flag) tag.flags += 1;
    if (tag.flags >= FLAGS_TO_REMOVE) tag.removed = true;
  }
  for (const raw of newTags) {
    const text = normalizeTag(raw);
    if (!text || text.length > 40) continue;
    const existing = chain.tags.find((t) => t.text === text);
    if (existing && !existing.removed) continue;
    if (existing?.removed) continue; // a removed tag stays removed
    chain.tags.push({ id: crypto.randomUUID().slice(0, 8), text, author: participant, ratings: [], flags: 0, removed: false });
  }
  chain.participants.push(participant);
  if (chain.participants.length >= db.settings.tagParticipantsTarget) chain.done = true;
  save();
  return chain;
}

/** Aggregated tags across items of one modality (input to process 4). */
export function tagSummary(m: TagModality) {
  const db = getDB();
  const agg = new Map<string, { text: string; items: number; ratings: number[] }>();
  for (const chain of Object.values(db.tagChains)) {
    if (chain.modality !== m) continue;
    for (const t of chain.tags) {
      if (t.removed) continue;
      const a = agg.get(t.text) ?? { text: t.text, items: 0, ratings: [] };
      a.items += 1;
      a.ratings.push(...t.ratings);
      agg.set(t.text, a);
    }
  }
  return [...agg.values()]
    .map((a) => ({ text: a.text, items: a.items, meanRating: a.ratings.length ? a.ratings.reduce((x, y) => x + y, 0) / a.ratings.length : null }))
    .sort((x, y) => y.items - x.items || (y.meanRating ?? 0) - (x.meanRating ?? 0));
}
