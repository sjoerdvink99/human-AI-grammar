/** tool_1 extract: cluster names from the extracted phrases, by class-based TF-IDF top terms. */
const STOP = new Set(
  "a an the and or but of to in on for with at by from is are was were be been it its this that these those as not no none i you he she they we my your our their me us them very so too just about into over than then there here".split(" ")
);
const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu)?.filter((t) => t.length > 2 && !STOP.has(t)) ?? [];

export function nameClusters(phrases: string[], assignments: number[], topN = 3): string[] {
  const k = assignments.length ? Math.max(...assignments) + 1 : 0;
  const tf: Map<string, number>[] = Array.from({ length: k }, () => new Map());
  phrases.forEach((p, i) => tokens(p).forEach((t) => tf[assignments[i]].set(t, (tf[assignments[i]].get(t) ?? 0) + 1)));
  const df = new Map<string, number>();
  tf.forEach((m) => m.forEach((_, t) => df.set(t, (df.get(t) ?? 0) + 1)));
  return tf.map((m, j) => {
    const scored = [...m.entries()]
      .map(([t, c]) => ({ t, s: c * Math.log(1 + k / (df.get(t) ?? 1)) }))
      .sort((a, b) => b.s - a.s || a.t.localeCompare(b.t))
      .slice(0, topN)
      .map((x) => x.t);
    return scored.length ? scored.join(" · ") : `cluster ${j + 1}`;
  });
}
