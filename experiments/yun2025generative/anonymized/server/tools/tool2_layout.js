// tool_2 translate — r12* topic texts + r13 overview → r14 spatial map.
// Topic positions come from PCA over TF-IDF vectors of the topic summaries (so topics with
// similar descriptions sit close together); bubble radius grows with the number of documents;
// documents are placed on a ring inside their topic bubble. Overlaps are relaxed iteratively.
import { tfidf, pca2 } from './text.js';

export function layoutMap(topics, overview, docs, { width = 1000, height = 700 } = {}) {
  const vocab = new Map();
  const sparse = tfidf(topics.map((t) => `${t.label} ${t.label} ${t.summary}`));
  sparse.forEach((v) => v.forEach((_, term) => { if (!vocab.has(term)) vocab.set(term, vocab.size); }));
  const dense = sparse.map((v) => { const a = new Array(vocab.size).fill(0); v.forEach((w, t) => (a[vocab.get(t)] = w)); return a; });
  const pts = topics.length > 2 ? pca2(dense) : topics.map((_, i) => [Math.cos((i * 2 * Math.PI) / Math.max(1, topics.length)) * 0.6, Math.sin((i * 2 * Math.PI) / Math.max(1, topics.length)) * 0.6]);
  const maxDocs = Math.max(1, ...topics.map((t) => t.doc_ids.length));
  const nodes = topics.map((t, i) => ({
    label: t.label,
    summary: t.summary,
    doc_ids: t.doc_ids,
    x: width / 2 + pts[i][0] * width * 0.32,
    y: height / 2 + pts[i][1] * height * 0.3,
    r: 45 + 55 * Math.sqrt(t.doc_ids.length / maxDocs),
  }));
  // relax overlaps
  for (let it = 0; it < 300; it++) {
    let moved = false;
    for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++) {
      const A = nodes[a], B = nodes[b];
      let dx = B.x - A.x, dy = B.y - A.y;
      let dist = Math.hypot(dx, dy);
      if (dist === 0) { dx = 1; dy = 0; dist = 1; }
      const need = A.r + B.r + 16;
      if (dist < need) {
        const push = (need - dist) / 2;
        A.x -= (dx / dist) * push; A.y -= (dy / dist) * push;
        B.x += (dx / dist) * push; B.y += (dy / dist) * push;
        moved = true;
      }
    }
    nodes.forEach((n) => { n.x = Math.min(width - n.r - 4, Math.max(n.r + 4, n.x)); n.y = Math.min(height - n.r - 4, Math.max(n.r + 30, n.y)); });
    if (!moved) break;
  }
  const byId = new Map(docs.map((d) => [d.id, d]));
  const docPoints = [];
  nodes.forEach((n, ti) => {
    const m = n.doc_ids.length;
    n.doc_ids.forEach((id, j) => {
      const ang = (j / m) * 2 * Math.PI - Math.PI / 2;
      const rr = m === 1 ? 0 : n.r * 0.62;
      docPoints.push({ doc_id: id, title: byId.get(id)?.title || id, topic: ti, x: n.x + Math.cos(ang) * rr, y: n.y + 14 + Math.sin(ang) * rr * 0.6 });
    });
  });
  return { width, height, overview, topics: nodes, docs: docPoints };
}
