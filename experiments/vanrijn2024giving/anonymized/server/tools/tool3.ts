// tool_3: analytics and matching. Pure functions.
import type { AggregateTable, Item, ItemRecord, MatchResult, ProfileSummary } from '../../shared/types.ts';
import { round } from './tool2.ts';

/** Process 7, tool_3 extract: r15 -> r18 per-descriptor summary. */
export function extractProfile(table: AggregateTable): ProfileSummary {
  const by = new Map<string, number[]>();
  for (const r of table.rows) (by.get(r.descriptor) ?? by.set(r.descriptor, []).get(r.descriptor)!).push(r.mean);
  const descriptors = [...by].map(([descriptor, v]) => {
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
    return { descriptor, min: round(Math.min(...v)), mean: round(mean), max: round(Math.max(...v)), sd: round(sd) };
  });
  descriptors.sort((a, b) => a.descriptor.localeCompare(b.descriptor));
  return { extractedAt: new Date().toISOString(), descriptors };
}

const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1),
  );
function jaccard(a: Set<string>, b: Set<string>) {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Field-wise similarity between two r3 records, weights sum to 1. */
export function recordSimilarity(a: ItemRecord, b: ItemRecord): Record<string, number> {
  const kw = jaccard(new Set(a.keywords.map((k) => k.toLowerCase())), new Set(b.keywords.map((k) => k.toLowerCase())));
  const style = jaccard(tokens(a.style), tokens(b.style));
  const medium = jaccard(tokens(a.medium), tokens(b.medium));
  const creator = a.creator && a.creator.toLowerCase() === b.creator.toLowerCase() ? 1 : 0;
  const year = a.year != null && b.year != null ? Math.max(0, 1 - Math.abs(a.year - b.year) / 100) : 0;
  const title = jaccard(tokens(a.title), tokens(b.title));
  return { keywords: kw, style, medium, creator, year, title };
}
const RECORD_WEIGHTS: Record<string, number> = { keywords: 0.35, style: 0.2, medium: 0.15, creator: 0.1, year: 0.1, title: 0.1 };

/** Process 8, tool_3 match: r19 selected item + r3* -> r20 records + r21 scores. */
export function matchByRecord(selectedId: string, items: Item[], limit = 10): MatchResult[] {
  const q = items.find((i) => i.id === selectedId);
  if (!q) throw new Error('selected item not found');
  return items
    .filter((i) => i.id !== selectedId)
    .map((i) => {
      const detail = recordSimilarity(q.record, i.record);
      const score = Object.entries(detail).reduce((s, [k, v]) => s + RECORD_WEIGHTS[k] * v, 0);
      return { itemId: i.id, record: i.record, score: round(score), detail: mapRound(detail) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Process 9, tool_3 match: r22 target + r18 + r15 + r3* -> r23 records + r24 scores.
 *  Distance is computed per descriptor in z-units using r18 sd, then mapped to a 0..1 score. */
export function matchByProfile(
  target: Record<string, number>,
  profile: ProfileSummary,
  table: AggregateTable,
  items: Item[],
  limit = 10,
): MatchResult[] {
  const sd = new Map(profile.descriptors.map((d) => [d.descriptor, d.sd > 0 ? d.sd : 1]));
  const descs = Object.keys(target).filter((d) => sd.has(d));
  if (descs.length === 0) throw new Error('target specifies no known descriptor');
  const results: MatchResult[] = [];
  for (const it of items) {
    const rows = table.rows.filter((r) => r.targetId === it.id);
    const detail: Record<string, number> = {};
    let sum = 0;
    let used = 0;
    for (const d of descs) {
      const r = rows.find((x) => x.descriptor === d);
      if (!r) continue;
      const z = (r.mean - target[d]) / sd.get(d)!;
      detail[d] = round(r.mean, 2);
      sum += z * z;
      used++;
    }
    if (used === 0) continue;
    const dist = Math.sqrt(sum / used);
    const coverage = used / descs.length;
    results.push({ itemId: it.id, record: it.record, score: round(coverage / (1 + dist)), detail });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

const mapRound = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));
