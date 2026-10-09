// Prompt (r2) helpers shared by server and client.
// A prompt is a comma-separated list of keywords: the subject first, then modifiers.

export interface WeightedKeyword {
  text: string;
  weight: number; // 1 = neutral (r34 sets other values)
}

export function splitKeywords(prompt: string): string[] {
  return prompt
    .split(',')
    .map((k) => k.trim().replace(/\s+/g, ' '))
    .filter((k) => k.length > 0);
}

export function joinKeywords(keywords: string[]): string {
  return keywords.join(', ');
}

/** tool_1 modify (processes 3 & 4): replace `target` with `keyword`, or append when there is no target. */
export function applyKeyword(prompt: string, keyword: string, target?: string): string {
  const keys = splitKeywords(prompt);
  const k = keyword.trim();
  if (!k) return prompt;
  const lower = keys.map((x) => x.toLowerCase());
  if (target) {
    const i = lower.indexOf(target.toLowerCase());
    if (i >= 0) {
      keys[i] = k;
      return joinKeywords(dedupe(keys));
    }
  }
  if (lower.includes(k.toLowerCase())) return joinKeywords(keys);
  return joinKeywords([...keys, k]);
}

function dedupe(keys: string[]): string[] {
  const seen = new Set<string>();
  return keys.filter((k) => {
    const l = k.toLowerCase();
    if (seen.has(l)) return false;
    seen.add(l);
    return true;
  });
}

/** Render weighted keywords in the common "(keyword:1.4)" emphasis syntax. */
export function weightedPromptText(keys: WeightedKeyword[]): string {
  return keys.map((k) => (Math.abs(k.weight - 1) < 1e-6 ? k.text : `(${k.text}:${k.weight.toFixed(1)})`)).join(', ');
}
