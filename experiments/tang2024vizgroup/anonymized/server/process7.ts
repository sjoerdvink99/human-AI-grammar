// Process 7: (r13 visual) -> [human specify] -> (r28 instruction record) -> [tool_3 execute] -> (r29)*
// The human step is the "Define metric from this view" form in client/ExploreView.tsx.
import { newId } from "../shared/slices";
import { VERDICTS, type MetricSpec, type SavedMetric } from "../shared/types";

export function validateMetric(m: MetricSpec): string | null {
  if (!m.name?.trim()) return "metric needs a name";
  if (m.aggregate === "rate") {
    if (m.field !== "verdict") return "rate metrics count verdicts";
    if (!(VERDICTS as readonly string[]).includes(String(m.target))) return "rate target must be a verdict";
    if (!(m.threshold >= 0 && m.threshold <= 1)) return "rate threshold must be between 0 and 1";
  } else if (m.aggregate === "mean") {
    if (m.field !== "latencyMs" && m.field !== "outputLength") return "mean needs a numeric field";
    if (!Number.isFinite(m.threshold)) return "threshold must be a number";
  } else return "aggregate must be rate or mean";
  if (m.direction !== "gte" && m.direction !== "lte") return "direction must be gte or lte";
  return null;
}

/** [tool_3 execute]: validate r28 and append it to the metric set r29. */
export function executeMetric_tool3(spec: MetricSpec, existing: SavedMetric[]): SavedMetric[] {
  const err = validateMetric(spec);
  if (err) throw new Error(err);
  return [...existing, { ...spec, threshold: Number(spec.threshold), id: newId("metric"), createdAt: new Date().toISOString() }];
}
