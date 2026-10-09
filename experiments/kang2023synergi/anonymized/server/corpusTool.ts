// tool_6 — the corpus tool. Its four operations in the design:
//   process 2: [tool_6 extract]  r3 → r4   extractTerms
//   process 3: [tool_6 select]   r15 → r16 selectEvidence
//   process 4/5: [tool_6 extract] r17 → r19 extractBoardDocs
//   process 6: [tool_6 execute]  r20 → r1  openDocument
import type { Board, BoardDoc, Document, Evidence, Highlight, QueryTerm } from '../shared/types.js';
import type { Corpus } from './corpus.js';
import { phraseKey, phrases } from './text.js';

/** [tool_6 extract] r3 (focus highlights) → r4 (query terms). */
export function extractTerms(corpus: Corpus, focus: Highlight[], max = 10): QueryTerm[] {
  const acc = new Map<string, { tf: number; ids: Set<string> }>();
  for (const h of focus) {
    for (const p of phrases(h.text)) {
      if ((corpus.df.get(p.key) ?? 0) === 0) continue; // unknown to the corpus: cannot be queried
      const e = acc.get(p.key) ?? { tf: 0, ids: new Set<string>() };
      e.tf += 1;
      e.ids.add(h.id);
      acc.set(p.key, e);
    }
  }
  const scored = [...acc.entries()].map(([key, e]) => ({
    term: key,
    // multi-word phrases are more specific; favour them slightly
    tfidf: e.tf * corpus.idf(key) * (1 + 0.5 * (key.split(' ').length - 1)),
    highlightIds: [...e.ids],
  }));
  scored.sort((a, b) => b.tfidf - a.tfidf);
  // drop unigrams that are already contained in a selected phrase
  const out: QueryTerm[] = [];
  for (const t of scored) {
    if (out.length >= max) break;
    if (out.some((o) => o.term.split(' ').includes(t.term) || t.term.split(' ').every((w) => o.term.includes(w)))) continue;
    out.push({ ...t, tfidf: +t.tfidf.toFixed(3) });
  }
  return out;
}

function phraseMatches(corpus: Corpus, key: string): Array<{ docId: string; sentenceIdx: number }> {
  const res: Array<{ docId: string; sentenceIdx: number }> = [];
  const parts = key.split(' ');
  for (const s of corpus.allSentences()) {
    if (s.keys.has(key) || (parts.length > 3 && parts.every((p) => s.keys.has(p)))) res.push({ docId: s.docId, sentenceIdx: s.idx });
  }
  return res;
}

/** [tool_6 select] r15 (selected concept node) → r16 (evidence passages). */
export function selectEvidence(corpus: Corpus, label: string, max = 12): Evidence[] {
  const key = phraseKey(label);
  if (!key) return [];
  return phraseMatches(corpus, key).slice(0, max).map(({ docId, sentenceIdx }) => {
    const d = corpus.docs.get(docId)!;
    const s = d.sentences[sentenceIdx];
    return { docId, title: d.doc.title, snippet: s.text, start: s.start, end: s.end };
  });
}

/** [tool_6 extract] r17 (board) → r19 (documents for the board).
 *  Nodes contribute tf-idf of their phrase; links contribute when both ends co-occur in one sentence. */
export function extractBoardDocs(corpus: Corpus, board: Board, max = 10): BoardDoc[] {
  const keys = new Map(board.nodes.map((n) => [n.id, phraseKey(n.label)]));
  const out: BoardDoc[] = [];
  for (const d of corpus.docs.values()) {
    let score = 0;
    const matched = new Set<string>();
    for (const n of board.nodes) {
      const k = keys.get(n.id)!;
      if (!k) continue;
      let tf = d.tf.get(k) ?? 0;
      if (tf === 0 && k.includes(' ')) {
        // partial credit for multi-word labels whose words all occur
        const parts = k.split(' ');
        if (parts.every((p) => d.tf.has(p))) tf = 0.5;
      }
      if (tf > 0) { score += (1 + Math.log(tf)) * corpus.idf(k); matched.add(n.label); }
    }
    for (const e of board.edges) {
      const a = keys.get(e.source), b = keys.get(e.target);
      if (!a || !b) continue;
      const co = d.sentences.filter((s) => s.keys.has(a) && s.keys.has(b)).length;
      if (co > 0) score += 2 * co;
    }
    if (score > 0) out.push({ docId: d.doc.id, title: d.doc.title, score: +score.toFixed(3), matched: [...matched] });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

/** [tool_6 execute] r20 (chosen document record) → r1_2 (document text). */
export function openDocument(corpus: Corpus, docId: string): Document | null {
  return corpus.docs.get(docId)?.doc ?? null;
}
