// tool_1 match — deterministic similarity matching: retrieval, grouping, joining.
import { cosine, kmeans, tfidf, sparseCosine } from './text.js';

/** P2: r4 (query vector) × passage vectors → r5* top-k passages. */
export function topKPassages(queryVec, passages, passageVecs, k = 6) {
  return passages
    .map((p, i) => ({ ...p, score: cosine(queryVec, passageVecs[i]) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** P3: r8* (doc vectors) → r9* groups of similar documents (k-means). */
export function groupBySimilarity(docs, vectors, k) {
  const { assign } = kmeans(vectors, k);
  const groups = [];
  assign.forEach((g, i) => {
    groups[g] ||= { group: g, doc_ids: [], texts: [] };
    groups[g].doc_ids.push(docs[i].id);
    groups[g].texts.push(`${docs[i].title}: ${docs[i].text.slice(0, 600)}`);
  });
  return groups;
}

/** P3: r10* labels × r9* groups → r11* (labels joined to their member documents). */
export function joinLabels(labels, groups, docs) {
  const byId = new Map(docs.map((d) => [d.id, d]));
  return groups.map((g, i) => ({
    label: labels[i],
    doc_ids: g.doc_ids,
    texts: g.doc_ids.map((id) => `${byId.get(id).title}: ${byId.get(id).text.slice(0, 800)}`),
  }));
}

/**
 * P4: r15* selection + r16* themes + r1* → r17* (selected docs matched to the user's themes).
 * Lexical TF-IDF similarity between each theme and each selected document; a document goes
 * to its best theme, or to "Other" when it shares no terms with any theme.
 */
export function matchThemes(docs, selectedIds, themes) {
  const selected = docs.filter((d) => selectedIds.includes(d.id));
  const vecs = tfidf([...themes, ...selected.map((d) => `${d.title} ${d.text}`)]);
  const themeVecs = vecs.slice(0, themes.length);
  const docVecs = vecs.slice(themes.length);
  const buckets = new Map(themes.map((t) => [t, []]));
  buckets.set('Other', []);
  selected.forEach((d, i) => {
    let best = 'Other', bs = 0;
    themeVecs.forEach((tv, j) => { const s = sparseCosine(tv, docVecs[i]); if (s > bs) { bs = s; best = themes[j]; } });
    buckets.get(best).push(d);
  });
  return [...buckets.entries()]
    .filter(([, ds]) => ds.length)
    .map(([label, ds]) => ({ label, doc_ids: ds.map((d) => d.id), texts: ds.map((d) => `${d.title}: ${d.text.slice(0, 800)}`) }));
}

/** P7/P8: r22* + r24* + r25* → r26* representative texts per cluster (closest to centroid). */
export function representatives(texts, vectors, assign, perCluster = 5) {
  const k = Math.max(...assign) + 1;
  const out = [];
  for (let c = 0; c < k; c++) {
    const idx = assign.map((a, i) => (a === c ? i : -1)).filter((i) => i >= 0);
    const d = vectors[0].length;
    const centroid = new Array(d).fill(0);
    idx.forEach((i) => vectors[i].forEach((x, j) => (centroid[j] += x)));
    const ranked = idx.map((i) => ({ i, s: cosine(vectors[i], centroid) })).sort((a, b) => b.s - a.s);
    out.push({ cluster: c, size: idx.length, texts: ranked.slice(0, perCluster).map((r) => texts[r.i].slice(0, 700)) });
  }
  return out;
}
