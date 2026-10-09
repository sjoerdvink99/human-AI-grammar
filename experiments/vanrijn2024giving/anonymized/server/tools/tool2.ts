// tool_2: the collection composer. Pure functions; the routes persist the results.
import type {
  AggregateRow,
  AggregateTable,
  Item,
  LabelReview,
  LabelSet,
  Modality,
  RatingSession,
  SoundSelection,
} from '../../shared/types.ts';

/** Process 1, tool_2 compose: r7 selections -> sounds attached to collection items (back to r1+r2+r3). */
export function composeSelections(items: Item[], selections: SoundSelection[]): Item[] {
  return items.map((it) => {
    const mine = selections.filter((s) => s.itemId === it.id);
    if (mine.length === 0) return it;
    const keep = new Set(it.soundIds);
    for (const s of mine) {
      if (s.decision === 'keep') keep.add(s.soundId);
      else keep.delete(s.soundId);
    }
    return { ...it, soundIds: [...keep] };
  });
}

export function normalizeLabel(l: string): string {
  return l.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Apply the reviews (r9/r11) to a label set, used to propose the r8_2/r10_2 draft. */
export function applyReviews(sets: LabelSet[], reviews: LabelReview[]): LabelSet[] {
  const byLabel = new Map(reviews.map((r) => [normalizeLabel(r.label), r]));
  return sets.map((s) => ({
    targetId: s.targetId,
    labels: s.labels.flatMap((l) => {
      const r = byLabel.get(normalizeLabel(l));
      if (!r || r.action === 'keep') return [l];
      if (r.action === 'drop') return [];
      return r.renameTo.trim() ? [r.renameTo] : [l];
    }),
  }));
}

/** Processes 2/3, tool_2 modify: r8_2/r10_2 -> r8_1/r10_1. Normalise, dedupe, drop empties. */
export function consolidateLabels(sets: LabelSet[]): LabelSet[] {
  const merged = new Map<string, Set<string>>();
  for (const s of sets) {
    const cur = merged.get(s.targetId) ?? new Set<string>();
    for (const l of s.labels) {
      const n = normalizeLabel(l);
      if (n) cur.add(n);
    }
    merged.set(s.targetId, cur);
  }
  return [...merged].map(([targetId, labels]) => ({ targetId, labels: [...labels].sort() }));
}

/** Processes 5/6, tool_2 compose: r14/r16 sessions -> r15/r17 aggregate table. */
export function aggregateRatings(sessions: RatingSession[], modality: Modality, descriptors: string[]): AggregateTable {
  const mine = sessions.filter((s) => s.modality === modality);
  const groups = new Map<string, number[]>();
  for (const s of mine)
    for (const r of s.rows) {
      if (!descriptors.includes(r.descriptor)) continue;
      const k = `${r.targetId}\u0000${r.descriptor}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(r.value);
    }
  const rows: AggregateRow[] = [...groups].map(([k, vals]) => {
    const [targetId, descriptor] = k.split('\u0000');
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    return { targetId, descriptor, mean: round(mean), sd: round(sd), n: vals.length };
  });
  rows.sort((a, b) => a.targetId.localeCompare(b.targetId) || a.descriptor.localeCompare(b.descriptor));
  return { modality, composedAt: new Date().toISOString(), sessions: mine.length, rows };
}

export const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
