// Deterministic prompt handling shared by server and client (part of tool_1: interactive prompt editor).

export interface Token {
  index: number;
  text: string;
  start: number;
  end: number;
}

export interface Phrase {
  text: string;
  start: number;
  end: number;
}

/** Word-level tokenization used for cross-attention (tokens are numbered from 0). */
export function tokenize(prompt: string): Token[] {
  const tokens: Token[] = [];
  const re = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(prompt))) {
    tokens.push({ index: tokens.length, text: m[0], start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

/** Comma-separated phrases of a prompt; each phrase after the subject is treated as a modifier. */
export function phrases(prompt: string): Phrase[] {
  const out: Phrase[] = [];
  let start = 0;
  for (let i = 0; i <= prompt.length; i++) {
    if (i === prompt.length || prompt[i] === ",") {
      const raw = prompt.slice(start, i);
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      if (text) out.push({ text, start: start + lead, end: start + lead + text.length });
      start = i + 1;
    }
  }
  return out;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function joinPhrases(list: string[]): string {
  return list.map((p) => p.trim()).filter(Boolean).join(", ");
}

/** tool_1 modify (process 3): replace one phrase (or a span inside a phrase) with another. */
export function replacePhrase(prompt: string, oldText: string, newText: string): string {
  const list = phrases(prompt).map((p) => p.text);
  const i = list.findIndex((p) => norm(p) === norm(oldText));
  if (i >= 0) {
    list[i] = newText;
    return joinPhrases(list);
  }
  const at = prompt.toLowerCase().indexOf(oldText.toLowerCase());
  if (at >= 0) return prompt.slice(0, at) + newText + prompt.slice(at + oldText.length);
  return joinPhrases([...list, newText]);
}

/** tool_1 modify (process 4): append chosen style modifiers that are not already in the prompt. */
export function appendPhrases(prompt: string, add: string[]): string {
  const list = phrases(prompt).map((p) => p.text);
  const have = new Set(list.map(norm));
  for (const a of add) {
    if (a.trim() && !have.has(norm(a))) {
      list.push(a.trim());
      have.add(norm(a));
    }
  }
  return joinPhrases(list);
}

/** Process 5 (human modify): deleting an unwanted modifier. */
export function removePhrase(prompt: string, text: string): string {
  return joinPhrases(phrases(prompt).map((p) => p.text).filter((p) => norm(p) !== norm(text)));
}
