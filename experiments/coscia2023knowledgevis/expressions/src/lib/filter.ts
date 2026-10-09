// Process 4, [tool_1 select]: (predictions_1) + (cluster_assignments_1) + (filters_1) -> (filtered_predictions_1)
import type { ClusterAssignment, Filters, PredictionRow } from "../types";

export const DEFAULT_FILTERS: Filters = { minProbability: 0, maxRank: 25, clusters: [], templates: [], values: [] };

export function isFiltering(f: Filters): boolean {
  return f.minProbability > 0 || f.maxRank < 25 || f.clusters.length > 0 || f.templates.length > 0 || f.values.length > 0;
}

export function applyFilters(rows: PredictionRow[], clusters: ClusterAssignment[], f: Filters): PredictionRow[] {
  const clusterOf = new Map(clusters.map((c) => [c.promptId, c.cluster]));
  return rows.filter(
    (r) =>
      r.probability >= f.minProbability &&
      r.rank <= f.maxRank &&
      (f.clusters.length === 0 || f.clusters.includes(clusterOf.get(r.promptId) ?? -1)) &&
      (f.templates.length === 0 || f.templates.includes(r.template)) &&
      (f.values.length === 0 || f.values.includes(r.value)),
  );
}
