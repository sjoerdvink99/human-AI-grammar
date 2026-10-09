import type { Filters, Paper, Point } from './types'

/** Process 2, [tool_5 select]: filters_1 -> visible_papers_1. */
export function selectVisible(papers: Paper[], f: Filters): Set<number> {
  const terms = f.text.toLowerCase().split(/\s+/).filter(Boolean)
  const out = new Set<number>()
  for (const p of papers) {
    if (f.yearMin !== null && p.year < f.yearMin) continue
    if (f.yearMax !== null && p.year > f.yearMax) continue
    if (f.venues.length && !f.venues.includes(p.venue)) continue
    if (f.authors.length && !f.authors.every((a) => p.authors.includes(a))) continue
    if (f.keywords.length && !f.keywords.every((k) => p.keywords.includes(k))) continue
    if (terms.length) {
      const hay = `${p.title} ${p.abstract} ${p.authors.join(' ')} ${p.keywords.join(' ')}`.toLowerCase()
      if (!terms.every((t) => hay.includes(t))) continue
    }
    out.add(p.id)
  }
  return out
}

export function isFiltering(f: Filters): boolean {
  return Boolean(f.text.trim() || f.keywords.length || f.authors.length || f.venues.length || f.yearMin !== null || f.yearMax !== null)
}

/** meta_view_1 / filtered_meta_1: counts of an attribute over a set of papers. */
export function countBy(papers: Paper[], ids: Set<number> | null, get: (p: Paper) => (string | number)[]): [string, number][] {
  const c = new Map<string, number>()
  for (const p of papers) {
    if (ids && !ids.has(p.id)) continue
    for (const v of get(p)) c.set(String(v), (c.get(String(v)) ?? 0) + 1)
  }
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** Process 5, [tool_5 match]: canvas_selection_1 (polygon in data space) -> selected_papers_1. */
export function pointsInPolygon(points: Point[], poly: Point[]): number[] {
  if (poly.length < 3) return []
  const out: number[] = []
  points.forEach(([x, y], i) => {
    let inside = false
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [xa, ya] = poly[a]
      const [xb, yb] = poly[b]
      if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) inside = !inside
    }
    if (inside) out.push(i)
  })
  return out
}
