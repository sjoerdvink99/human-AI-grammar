// Deterministic text helpers shared by tool_1 and the server.

export interface Sentence {
  index: number;
  start: number;
  end: number;
  text: string;
}

export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const re = /[^.!?\n]+(?:[.!?]+|\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const start = m.index + lead;
    out.push({ index: out.length, start, end: start + trimmed.length, text: trimmed });
  }
  return out;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Regex matching a concept label as a whole phrase, case-insensitive, optional plural "s". */
export function labelRegex(label: string): RegExp {
  const words = label.trim().split(/\s+/).map(escapeRe).join('\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${words}(?:s|es)?(?![\\p{L}\\p{N}])`, 'giu');
}

export function occursIn(label: string, text: string): boolean {
  return labelRegex(label).test(text);
}

/** Indices of sentences in which the label occurs. */
export function sentencesContaining(label: string, sentences: Sentence[]): number[] {
  return sentences.filter((s) => occursIn(label, s.text)).map((s) => s.index);
}

export interface Span {
  start: number;
  end: number;
  key: string; // whatever the caller associates (entity id)
}

/** All occurrences of the given labels in text, longest-first, non-overlapping. */
export function findSpans(text: string, items: { key: string; label: string }[]): Span[] {
  const sorted = [...items].sort((a, b) => b.label.length - a.label.length);
  const taken: Span[] = [];
  for (const it of sorted) {
    if (!it.label.trim()) continue;
    const re = labelRegex(it.label);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const s = { start: m.index, end: m.index + m[0].length, key: it.key };
      if (!taken.some((t) => s.start < t.end && t.start < s.end)) taken.push(s);
    }
  }
  return taken.sort((a, b) => a.start - b.start);
}

export function slug(label: string): string {
  return label.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
}
