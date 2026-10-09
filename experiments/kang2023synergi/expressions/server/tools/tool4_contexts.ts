// tool_4 extract: source_documents -> citation_contexts (sentences that cite other work).
import type { CitationContext, Paper, Segment } from "../../shared/types.ts";

export const MAX_CONTEXTS_PER_DOC = 35;

/** Split a paragraph's segments into sentences, keeping cite segments intact. */
export function splitSentences(segments: Segment[]): Segment[][] {
  const out: Segment[][] = [];
  let cur: Segment[] = [];
  for (const seg of segments) {
    if (seg.kind === "cite") {
      cur.push(seg);
      continue;
    }
    const parts = seg.text.split(/(?<=[.!?])\s+(?=[A-Z(\[])/);
    parts.forEach((part, i) => {
      if (i > 0) {
        out.push(cur);
        cur = [];
      }
      if (part) cur.push({ kind: "text", text: part });
    });
  }
  if (cur.length) out.push(cur);
  return out;
}

export function extractCitationContexts(docs: Paper[]): CitationContext[] {
  const all: CitationContext[] = [];
  for (const doc of docs) {
    let n = 0;
    for (const sec of doc.sections) {
      for (const para of sec.paragraphs) {
        for (const sent of splitSentences(para.segments)) {
          if (n >= MAX_CONTEXTS_PER_DOC) break;
          const keys = [...new Set(sent.flatMap((s) => (s.kind === "cite" ? s.keys : [])))];
          if (!keys.length) continue;
          const sentence = sent.map((s) => s.text).join("").replace(/\s+/g, " ").trim();
          if (sentence.length < 40) continue;
          all.push({
            id: `${doc.id}#${para.id}.${n}`,
            sentence: sentence.length > 700 ? sentence.slice(0, 700) + "…" : sentence,
            section: sec.title,
            citingPaper: { id: doc.openalexId ?? doc.id, title: doc.title, arxivId: doc.arxivId, year: doc.year },
            cited: keys.map((k) => {
              const b = doc.bibliography[k];
              return { key: k, label: b.label, title: b.title, authors: b.authors, year: b.year, arxivId: b.arxivId };
            }),
          });
          n++;
        }
      }
    }
  }
  return all;
}
