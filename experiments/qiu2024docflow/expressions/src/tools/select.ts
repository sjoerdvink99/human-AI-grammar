import { polygonContains } from 'd3';

/** P3 tool_1 select: relevance_scores + retrieval_threshold -> retrieved_documents_2 */
export function filterByThreshold(rows: number[], scores: number[], threshold: number) {
  const keep = scores.map((s, i) => [rows[i], s] as const).filter(([, s]) => s >= threshold);
  return { rows: keep.map(([r]) => r), scores: keep.map(([, s]) => s) };
}

/** P6 tool_1 select: retrieved_documents + category_memberships + chosen_categories -> category_documents */
export function rowsInCategories(rows: number[], memberships: number[], chosen: number[]) {
  return rows.filter((_, i) => chosen.includes(memberships[i]));
}

/** P7 tool_1 select: map_layout + lasso -> selected_documents (rows whose screen point is inside the polygon) */
export function pointsInPolygon(points: [number, number][], polygon: [number, number][]) {
  if (polygon.length < 3) return [];
  return points.flatMap((p, i) => (polygonContains(polygon, p) ? [i] : []));
}
