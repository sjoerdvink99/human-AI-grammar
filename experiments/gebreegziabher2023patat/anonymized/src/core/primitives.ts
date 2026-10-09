import type { HumanLabel, Primitive, Row } from './types';

const STOP = new Set(
  `a an the and or but if then so of to in on at for from by with without about as is are was were be been being am
   i me my we our you your he she it its they them their this that these those there here what which who whom when where
   why how all any both each few more most other some such no nor not only own same than too very can will just
   do does did doing have has had having would should could may might must shall up down out over under again
   further once also into through during before after above below off s t don im ive id ill hi hello please thanks
   thank get got one two us`.split(/\s+/),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).map((t) => t.replace(/^'+|'+$/g, '')).filter(Boolean);
}

/** Light suffix stripping so that "charged", "charges" and "charge" share one primitive. */
export function stem(w: string): string {
  if (w.length <= 4) return w;
  const rules: Array<[RegExp, string]> = [[/(ies|ing|ed|es|ly|s)$/, '']];
  for (const [re, rep] of rules) {
    if (re.test(w)) {
      const r = w.replace(re, rep);
      if (r.length >= 3) return r;
    }
  }
  return w;
}

function rowTerms(text: string): Set<string> {
  const toks = tokenize(text);
  const out = new Set<string>();
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!STOP.has(t) && t.length > 2 && !/^\d+$/.test(t)) out.add(`w:${stem(t)}`);
    const n = toks[i + 1];
    if (n && !(STOP.has(t) && STOP.has(n))) out.add(`b:${t} ${n}`);
  }
  return out;
}

/**
 * tool_2 extract: r1 + r2 + r3 → r4 primitives.
 * Words and bigrams occurring in human-labelled rows, with per-label counts and dataset doc frequency.
 */
export function extractPrimitives(rows: Row[], labels: HumanLabel[], schemaLabels: string[]): Primitive[] {
  const byId = new Map(labels.map((l) => [l.rowId, l.label]));
  const docFreq = new Map<string, number>();
  const counts = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const terms = rowTerms(row.text);
    const lab = byId.get(row.id);
    for (const term of terms) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
      if (lab && schemaLabels.includes(lab)) {
        let c = counts.get(term);
        if (!c) counts.set(term, (c = {}));
        c[lab] = (c[lab] ?? 0) + 1;
      }
    }
  }
  const out: Primitive[] = [];
  for (const [term, c] of counts) {
    out.push({
      kind: term.startsWith('w:') ? 'word' : 'bigram',
      value: term.slice(2),
      countsByLabel: c,
      docFreq: docFreq.get(term) ?? 0,
    });
  }
  return out;
}
