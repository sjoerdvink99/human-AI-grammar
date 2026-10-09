// Deterministic tool functions shared by server and client.

/** tool_2 match: cosine similarity between two vectors */
export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export function tokenize(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
}

/**
 * tool_1 evaluate → ai_similarity: how close the edited feedback is to the generated text.
 * 1 − (word-level Levenshtein distance / max length). 1 = unchanged, 0 = fully rewritten.
 */
export function editSimilarity(generated: string, edited: string): number {
  const a = tokenize(generated);
  const b = tokenize(edited);
  if (a.length === 0 && b.length === 0) return 1;
  const prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

/** tool: split essay text into sentences (deterministic parsing, used to anchor evidence spans) */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    const flat = para.replace(/\s+/g, ' ').trim();
    if (!flat) continue;
    const parts = flat.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) ?? [flat];
    for (const p of parts) {
      const s = p.trim();
      if (s) out.push(s);
    }
  }
  return out;
}
