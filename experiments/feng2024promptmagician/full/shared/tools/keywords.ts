/** Prompt keyword tokenisation shared by TF-IDF, matching, and span highlighting. */
const STOP = new Set(
  "a an the of and or in on at to with by for from is are be as it its this that into over under very highly some".split(" "),
);

/**
 * Prompts are comma-separated modifier lists (DiffusionDB style). Short chunks
 * (<= 3 words) are kept as whole keyword phrases; longer chunks (usually the
 * subject clause) contribute their content words.
 */
export function promptKeywords(prompt: string): string[] {
  const out: string[] = [];
  for (const raw of prompt.toLowerCase().split(/[,;|\n]+/)) {
    const chunk = raw.replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/\s+/g, " ").trim();
    if (!chunk) continue;
    const words = chunk.split(" ");
    if (words.length <= 3) {
      const w = words.filter((x) => !STOP.has(x));
      if (w.length) out.push(w.join(" "));
    } else {
      for (const w of words) if (!STOP.has(w) && w.length > 2) out.push(w);
    }
  }
  return out;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function keywordRegex(keyword: string) {
  const parts = keyword.trim().split(/\s+/).map(escapeRe);
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join("[\\s,]+(?:(?:a|an|the|of|and)\\s+)*")}(?![\\p{L}\\p{N}])`, "giu");
}

export function promptContains(prompt: string, keyword: string) {
  return keywordRegex(keyword).test(prompt);
}
