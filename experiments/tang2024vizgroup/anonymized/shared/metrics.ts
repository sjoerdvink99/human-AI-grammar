import { applySlice } from "./slices";
import type { Group, MetricRow, MetricSpec, ResultRow, SavedSlice, ThresholdFailure } from "./types";

export function computeMetric(rows: ResultRow[], m: MetricSpec): number | null {
  if (rows.length === 0) return null;
  if (m.aggregate === "rate") {
    const field = m.field as keyof ResultRow;
    return rows.filter((r) => String(r[field]) === String(m.target)).length / rows.length;
  }
  const vals = rows.map((r) => Number(r[m.field as keyof ResultRow])).filter((v) => Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/**
 * Process 8, [tool_3 extract]: r27 + r29 + r6 + r18 → r30.
 * One row per (slice or group) × config × metric.
 */
export function extractMetricTable_tool3(
  slices: SavedSlice[],
  metrics: MetricSpec[],
  table: ResultRow[],
  groups: Group[],
): MetricRow[] {
  const configs = [...new Set(table.map((r) => r.configName))];
  const out: MetricRow[] = [];
  const units: { id: string; name: string; kind: "slice" | "group"; rows: ResultRow[] }[] = [
    ...slices.map((s) => ({ id: s.id, name: s.name, kind: "slice" as const, rows: applySlice(table, s.filters) })),
    ...groups.map((g) => ({
      id: g.id,
      name: `${g.topic}`,
      kind: "group" as const,
      rows: table.filter((r) => g.rowIds.includes(r.id)),
    })),
  ];
  // groups are per topic × config; merge groups with same topic so each unit spans configs
  const merged = new Map<string, (typeof units)[number]>();
  for (const u of units) {
    const key = `${u.kind}:${u.name}`;
    if (u.kind === "group" && merged.has(key)) merged.get(key)!.rows.push(...u.rows);
    else merged.set(u.kind === "group" ? key : u.id, { ...u, rows: [...u.rows] });
  }
  for (const u of merged.values()) {
    for (const c of configs) {
      const rows = u.rows.filter((r) => r.configName === c);
      for (const m of metrics) {
        out.push({
          sliceId: u.id,
          sliceName: u.name,
          sliceKind: u.kind,
          configName: c,
          metricId: m.id,
          metricName: m.name,
          value: computeMetric(rows, m),
          n: rows.length,
        });
      }
    }
  }
  return out;
}

/**
 * Process 9, [tool_3 evaluate]: r27 + r29 + r6 + r18 → r32.
 * Returns the cells whose metric value violates the metric's threshold.
 */
export function evaluateThresholds_tool3(
  slices: SavedSlice[],
  metrics: MetricSpec[],
  table: ResultRow[],
  groups: Group[],
): ThresholdFailure[] {
  const rows = extractMetricTable_tool3(slices, metrics, table, groups);
  const byId = new Map(metrics.map((m) => [m.id, m]));
  return rows
    .filter((r) => {
      const m = byId.get(r.metricId)!;
      if (r.value === null) return false;
      return m.direction === "gte" ? r.value < m.threshold : r.value > m.threshold;
    })
    .map((r) => ({ ...r, threshold: byId.get(r.metricId)!.threshold, direction: byId.get(r.metricId)!.direction }));
}
