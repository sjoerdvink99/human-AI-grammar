// Pure, DOM-free tool steps (also unit-tested from test/).

/** filters_1 (instruction record) shape. */
export const emptyFilters = () => ({ text: '', author: '', keyword: '', venues: null, yearMin: null, yearMax: null });

/** Process 2 [tool_5 select]: paper_corpus + filters -> visible_papers (Set of ids). */
export function applyFilters(papers, f) {
  const text = f.text.trim().toLowerCase(), author = f.author.trim().toLowerCase(), kw = f.keyword.trim().toLowerCase();
  const out = new Set();
  for (const p of papers) {
    if (text && !(p.title + ' ' + p.abstract).toLowerCase().includes(text)) continue;
    if (author && !p.authors.some(a => a.toLowerCase().includes(author))) continue;
    if (kw && !p.keywords.some(k => k.includes(kw))) continue;
    if (f.venues && !f.venues.has(p.venue)) continue;
    if (f.yearMin != null && p.year < f.yearMin) continue;
    if (f.yearMax != null && p.year > f.yearMax) continue;
    out.add(p.id);
  }
  return out;
}

/** Process 5 [tool_5 match]: canvas_selection (polygon, data coords) -> selected_papers (Set of ids). */
export function pointsInPolygon(papers, xyOf, polygon) {
  const out = new Set();
  if (!polygon || polygon.length < 3) return out;
  for (const p of papers) {
    const [x, y] = xyOf(p);
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) out.add(p.id);
  }
  return out;
}

/** meta_view / filtered_meta: summary tables over a set of papers. */
export function summarize(papers) {
  const count = (vals) => {
    const m = new Map();
    for (const v of vals) m.set(v, (m.get(v) || 0) + 1);
    return [...m.entries()];
  };
  return {
    years: count(papers.map(p => p.year)).sort((a, b) => a[0] - b[0]),
    venues: count(papers.map(p => p.venue)).sort((a, b) => b[1] - a[1]),
    authors: count(papers.flatMap(p => p.authors)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8),
    keywords: count(papers.flatMap(p => p.keywords)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10),
  };
}

/** Process 6 [tool_7 translate]: saved_papers -> saved_papers_json. */
export function exportSavedJson(saved) {
  return JSON.stringify(saved.map(({ paper, score, embedding, seeds }) => ({
    id: paper.id, title: paper.title, authors: paper.authors, year: paper.year, venue: paper.venue,
    doi: paper.doi, abstract: paper.abstract, keywords: paper.keywords,
    similarity: { score: +score.toFixed(4), embedding, seeds },
  })), null, 2);
}
