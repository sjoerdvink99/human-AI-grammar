import type { Doc } from "./types";

/** tool_1 match: keyword search. Terms are AND-ed; "quoted phrases" match exactly; case-insensitive. */
export function keywordMatch(query: string, docs: Doc[]): Doc[] {
  const phrases = [...query.matchAll(/"([^"]+)"/g)].map((m) => m[1].toLowerCase());
  const words = query.replace(/"[^"]*"/g, " ").toLowerCase().split(/\s+/).filter(Boolean);
  const terms = [...phrases, ...words];
  if (!terms.length) return [];
  return docs.filter((d) => {
    const t = d.text.toLowerCase();
    return terms.every((w) => t.includes(w));
  });
}

export function highlightTerms(query: string): string[] {
  const phrases = [...query.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  return [...phrases, ...query.replace(/"[^"]*"/g, " ").split(/\s+/).filter(Boolean)];
}
