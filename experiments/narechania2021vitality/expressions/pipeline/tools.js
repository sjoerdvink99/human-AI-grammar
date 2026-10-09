// Deterministic tools of process 1.
import { UMAP } from 'umap-js';

export const TARGET_VENUES = [
  'IEEE Trans. Vis. Comput. Graph.', 'IEEE VIS (Short Papers)', 'Comput. Graph. Forum', 'CHI', 'IEEE PacificVis',
];

/** tool_1 select: dblp_records -> venue_records */
export function selectVenues(dblpRecords, venues = TARGET_VENUES) {
  const set = new Set(venues);
  return dblpRecords.filter(r => set.has(r.venue));
}

const STOP = new Set('a an the and or of for in on with to we our is are be by this that from as at it its into via using based approach present paper show also can which these their study two'.split(' '));

/** Deterministic keyword extraction: most frequent non-stopword uni/bigrams of title (x2) + abstract. */
export function extractKeywords(title, abstract, n = 5) {
  const tokens = s => s.toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !STOP.has(w));
  const counts = new Map();
  const add = (ws, w8) => {
    ws.forEach((w, i) => {
      counts.set(w, (counts.get(w) || 0) + w8);
      if (i > 0) { const bg = `${ws[i - 1]} ${w}`; counts.set(bg, (counts.get(bg) || 0) + w8 * 1.5); }
    });
  };
  add(tokens(title), 2);
  add(tokens(abstract), 1);
  const ranked = [...counts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const out = [];
  for (const [k] of ranked) {
    if (out.some(o => o.includes(k) || k.includes(o))) continue;
    out.push(k);
    if (out.length === n) break;
  }
  return out;
}

/** tool_2 extract: venue_records + abstract source -> augmented_records */
export function extractAugment(venueRecords, abstracts) {
  return venueRecords.map(r => {
    const abstract = abstracts[r.doi] || '';
    return { ...r, abstract, keywords: abstract ? extractKeywords(r.title, abstract) : [] };
  });
}

/** tool_3 modify: augmented_records -> paper_corpus (dedupe, drop incomplete, normalise, assign ids) */
export function cleanCorpus(augmented) {
  const seen = new Set();
  const out = [];
  for (const r of augmented) {
    const title = String(r.title || '').replace(/\s+/g, ' ').replace(/\.$/, '').trim();
    const norm = title.toLowerCase();
    if (!title || !r.abstract || seen.has(norm)) continue;
    seen.add(norm);
    out.push({
      id: `p${String(out.length + 1).padStart(4, '0')}`,
      title,
      authors: (r.authors || []).map(a => a.replace(/\s\d{4}$/, '').trim()),
      year: Number(r.year),
      venue: r.venue,
      doi: r.doi || '',
      abstract: r.abstract.trim(),
      keywords: r.keywords || [],
    });
  }
  return out;
}

/** tool_4 translate: embeddings -> 2-D projection (seeded UMAP), scaled to [0,1]. */
export function project(vectors, seed = 7) {
  let s = seed;
  const random = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(15, vectors.length - 1), minDist: 0.1, random });
  const coords = umap.fit(vectors);
  const xs = coords.map(c => c[0]), ys = coords.map(c => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return coords.map(([x, y]) => [+((x - x0) / (x1 - x0 || 1)).toFixed(4), +((y - y0) / (y1 - y0 || 1)).toFixed(4)]);
}
