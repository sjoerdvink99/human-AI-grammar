// tool_1 extract — deterministic candidate-term extraction (r1 → r2, r23 → r2_2, r33 + r32 → r34).
import type { Profile, TermRecord } from "../shared/types.js";

const STOP = new Set(
  `a about above after again against all am an and any are as at be because been before being below between both but by
  can could did do does doing down during each few for from further had has have having he her here hers herself him himself
  his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours
  ourselves out over own same she should so some such than that the their theirs them themselves then there these they this
  those through to too under until up very was we were what when where which while who whom why will with would you your
  yours yourself yourselves make makes made want wants need needs like get gets please something someone thing things use
  using also into onto via let lets show create design image picture post idea ideas way ways really much many one two`
    .split(/\s+/)
    .filter(Boolean),
);

function tokens(text: string): { word: string; index: number }[] {
  const out: { word: string; index: number }[] = [];
  const re = /[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ word: m[0].toLowerCase().replace(/'s$/, ""), index: m.index });
  return out;
}

/**
 * Extract unigrams and adjacent-content-word bigrams, ranked by frequency then first position.
 * `extra` terms (e.g. profile keywords in process 7) are merged in.
 */
export function tool1Extract(text: string, extra: string[] = [], max = 24): TermRecord {
  const toks = tokens(text);
  const map = new Map<string, { term: string; count: number; firstIndex: number }>();
  const add = (term: string, index: number) => {
    const e = map.get(term);
    if (e) e.count++;
    else map.set(term, { term, count: 1, firstIndex: index });
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (STOP.has(t.word) || t.word.length < 3) continue;
    add(t.word, t.index);
    const n = toks[i + 1];
    if (n && !STOP.has(n.word) && n.word.length >= 3 && n.index - (t.index + t.word.length) <= 2) {
      add(`${t.word} ${n.word}`, t.index);
    }
  }
  let offset = text.length;
  for (const x of extra) {
    const term = x.trim().toLowerCase();
    if (term) add(term, offset++);
  }
  const terms = [...map.values()].sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex).slice(0, max);
  return { source: text, terms };
}

/** Text used as tool_1 input in process 7: instruction r33 plus profile r32 keywords/values. */
export function profileExtraTerms(p: Profile): string[] {
  return [...p.keywords, ...p.values];
}
