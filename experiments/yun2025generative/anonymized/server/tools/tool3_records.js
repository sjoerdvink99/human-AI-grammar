// tool_3 decompose / assign / compose — operations over paper records.
import { kmeans } from './text.js';

/** r21* → r22* texts + r23* metadata */
export function decompose(records) {
  return {
    texts: records.map((r) => `${r.title}. ${r.abstract}`),
    metadata: records.map((r) => ({ id: r.id, title: r.title, year: r.year, category: r.category, authors: r.authors, url: r.url })),
  };
}

/** r24* → r25* cluster ids (k-means) */
export function kmeansAssign(vectors, k) {
  return kmeans(vectors, k).assign;
}

export function defaultK(n) {
  return Math.max(2, Math.min(8, Math.round(Math.sqrt(n / 2))));
}

/** labels per record + r23* metadata → r28/r33 per-paper table */
export function composeTable(labelsPerRecord, metadata) {
  return {
    columns: ['label', 'title', 'year', 'category', 'authors', 'url'],
    rows: metadata.map((m, i) => ({ label: labelsPerRecord[i], title: m.title, year: m.year, category: m.category, authors: m.authors.slice(0, 3).join(', ') + (m.authors.length > 3 ? ' et al.' : ''), url: m.url })),
  };
}
