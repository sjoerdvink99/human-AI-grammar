// Processes 5 and 6 (Rate robot appearances / voices):
//   [human evaluate] five-point sliders on randomly chosen attributes → *_ratings_raw_1
//   [tool_2 compose] aggregate to *_ratings_1 (mean per item × attribute)
import type { RatingTable, RawRating, TagModality } from '../shared/types.ts';
import { getDB, save } from './store.ts';
import { labelItems } from './tagging.ts';

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const rawFor = (m: TagModality) => (m === 'image' ? getDB().imageRatingsRaw : getDB().voiceRatingsRaw);

export function nextRatingTask(m: TagModality, participant: string) {
  const db = getDB();
  if (db.attributes.length === 0) return { error: 'No attributes selected yet (process 4).' };
  const raw = rawFor(m);
  const items = labelItems(m).filter((r) => !raw.some((x) => x.participant === participant && x.itemId === r.id));
  if (!items.length) return null;
  // least-rated item first
  const counts = (id: string) => raw.filter((x) => x.itemId === id).length;
  items.sort((a, b) => counts(a.id) - counts(b.id));
  const robot = items[0];
  // prefer attributes with fewest ratings on this item, random among ties
  const attrCount = (a: string) => raw.filter((x) => x.itemId === robot.id && x.attribute === a).length;
  const attributes = shuffle(db.attributes)
    .sort((a, b) => attrCount(a) - attrCount(b))
    .slice(0, db.settings.attributesPerRater);
  return {
    robot,
    voiceUrl: m === 'voice' ? db.matchChains[robot.id].finalVoiceUrl ?? null : null,
    attributes: shuffle(attributes),
  };
}

export function submitRatings(m: TagModality, participant: string, itemId: string, values: Record<string, number>) {
  const db = getDB();
  const raw = rawFor(m);
  if (raw.some((x) => x.participant === participant && x.itemId === itemId)) throw new Error('already rated');
  for (const [attribute, value] of Object.entries(values)) {
    if (!db.attributes.includes(attribute)) throw new Error(`unknown attribute ${attribute}`);
    if (!(value >= 1 && value <= 5)) throw new Error('ratings must be 1–5');
    raw.push({ participant, itemId, attribute, value, at: Date.now() });
  }
  save();
}

/** [tool_2 compose]: raw ratings → aggregated table. */
export function aggregateRatings(raw: RawRating[], items: string[], attributes: string[]): RatingTable {
  const sums = items.map(() => attributes.map(() => 0));
  const counts = items.map(() => attributes.map(() => 0));
  for (const r of raw) {
    const i = items.indexOf(r.itemId);
    const j = attributes.indexOf(r.attribute);
    if (i < 0 || j < 0) continue;
    sums[i][j] += r.value;
    counts[i][j] += 1;
  }
  return { items, attributes, means: sums.map((row, i) => row.map((s, j) => (counts[i][j] ? s / counts[i][j] : null))), counts };
}

export function ratingTable(m: TagModality): RatingTable {
  const db = getDB();
  const raw = rawFor(m);
  const items = (m === 'image' ? db.robots : labelItems('voice')).map((r) => r.id);
  return aggregateRatings(raw, items, db.attributes);
}
