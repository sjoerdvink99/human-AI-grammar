// Process 2: diffusion_db_entries → [tool_2 extract] → modifier_frequencies → [tool_1 select] → popular_modifiers.
import { splitModifiers } from "../../shared/prompt.ts";
import type { DbEntry, ModifierFrequency } from "../../shared/types.ts";

/** tool_2 extract: count how often each modifier appears across the gallery prompts. */
export function extractModifierFrequencies(entries: DbEntry[]): ModifierFrequency[] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    for (const m of new Set(splitModifiers(e.prompt))) counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  return [...counts].map(([modifier, count]) => ({ modifier, count })).sort((a, b) => b.count - a.count || a.modifier.localeCompare(b.modifier));
}

/** tool_1 select: the most frequent modifiers (at least minCount occurrences, at most n). */
export function selectPopularModifiers(freqs: ModifierFrequency[], n = 60, minCount = 3): string[] {
  return freqs.filter((f) => f.count >= minCount).slice(0, n).map((f) => f.modifier);
}
