// Process 2: Mine popular image modifiers.
import type { DbEntry, ModifierFrequency } from "../shared/types";

export const STOP_WORDS = new Set(
  ("a an the and or but of in on at to for with by from as is are was were be been it its this that these those " +
    "into over under above below up down out off very so too than then there their they he she his her him we our " +
    "you your i me my not no yes can will just").split(" "),
);

const words = (segment: string) => segment.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];

/**
 * tool_2 extract: n-gram frequency mining over the prompts of diffusion_db_entries.
 * Counts 1-, 2- and 3-word phrases within each comma-separated segment (n-grams do not cross commas),
 * removes phrases made only of stop words, and orders by frequency.
 */
export function tool2MineNgrams(entries: DbEntry[], maxN = 3): ModifierFrequency[] {
  const counts = new Map<string, ModifierFrequency>();
  for (const e of entries) {
    const seen = new Set<string>(); // count each phrase once per prompt (document frequency)
    for (const segment of e.prompt.split(",")) {
      const w = words(segment);
      for (let n = 1; n <= maxN; n++) {
        for (let i = 0; i + n <= w.length; i++) {
          const gram = w.slice(i, i + n);
          if (gram.every((x) => STOP_WORDS.has(x))) continue;
          const phrase = gram.join(" ");
          if (seen.has(phrase)) continue;
          seen.add(phrase);
          const row = counts.get(phrase) ?? { phrase, n, count: 0 };
          row.count++;
          counts.set(phrase, row);
        }
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || b.n - a.n || a.phrase.localeCompare(b.phrase));
}

/**
 * tool_1 select: popular_modifiers from modifier_frequencies.
 * Keeps the most frequent phrases; a shorter phrase is dropped when a longer phrase containing it has the
 * same count (e.g. "greg" is subsumed by "by greg rutkowski"), and phrases starting or ending with a stop
 * word are dropped in favour of their content form.
 */
export function selectPopularModifiers(freq: ModifierFrequency[], limit = 60, minCount = 3): string[] {
  const rows = freq.filter((r) => r.count >= minCount);
  const out: string[] = [];
  for (const r of rows) {
    const w = r.phrase.split(" ");
    if (STOP_WORDS.has(w[w.length - 1])) continue;
    if (w.length > 1 && STOP_WORDS.has(w[0]) && w[0] !== "by") continue;
    const subsumed = rows.some(
      (o) => o.n > r.n && o.count === r.count && ` ${o.phrase} `.includes(` ${r.phrase} `),
    );
    if (subsumed) continue;
    out.push(r.phrase);
    if (out.length >= limit) break;
  }
  return out;
}
