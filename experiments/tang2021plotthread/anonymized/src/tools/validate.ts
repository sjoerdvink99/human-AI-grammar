// Validation of generative output (r9): every spec must reference real fields with compatible types.
import { AGGREGATES, MARKS, type ChartSpec, type Dataset, type Recommendation } from "../types";
import { newId } from "./execute";

export function validateSpec(raw: unknown, ds: Dataset): { spec: ChartSpec | null; error?: string } {
  if (!raw || typeof raw !== "object") return { spec: null, error: "not an object" };
  const r = raw as Record<string, unknown>;
  const field = (n: unknown) => ds.fields.find((f) => f.name === n);
  const mark = MARKS.includes(r.mark as never) ? (r.mark as ChartSpec["mark"]) : null;
  if (!mark) return { spec: null, error: `invalid mark ${String(r.mark)}` };
  const x = field(r.x);
  if (!x) return { spec: null, error: `unknown x field ${String(r.x)}` };
  let y = r.y === null || r.y === undefined || r.y === "" ? null : field(r.y);
  if (y === undefined) return { spec: null, error: `unknown y field ${String(r.y)}` };
  if (y && y.type !== "number") return { spec: null, error: `y field ${y.name} is not numeric` };
  let aggregate = AGGREGATES.includes(r.aggregate as never) ? (r.aggregate as ChartSpec["aggregate"]) : "mean";
  if (!y) aggregate = "count";
  if (y && aggregate === "count") y = null;
  const color = r.color ? field(r.color) : null;
  if (r.color && (!color || color.type !== "string")) return { spec: null, error: `color must be a categorical field` };
  if (mark === "point" && x.type === "string" && aggregate === "none") aggregate = "mean";
  if ((mark === "line" || mark === "area") && x.type === "string" && aggregate === "none") aggregate = "mean";
  if (mark === "bar" && x.type !== "string" && aggregate === "none") aggregate = "mean";
  return {
    spec: {
      id: newId("spec"),
      title: typeof r.title === "string" && r.title.trim() ? r.title.slice(0, 80) : `${y?.name ?? "count"} by ${x.name}`,
      mark,
      x: x.name,
      y: y?.name ?? null,
      color: color?.name ?? null,
      aggregate,
      note: typeof r.why === "string" ? r.why.slice(0, 240) : undefined,
    },
  };
}

export function specKey(s: ChartSpec) {
  return [s.mark, s.x, s.y, s.color, s.aggregate].join("|");
}

export function validateRecommendation(raw: unknown, ds: Dataset, existing: ChartSpec[] = []): { rec: Recommendation; errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const seen = new Set(existing.map(specKey));
  const main = r.main === undefined ? { spec: null } : validateSpec(r.main, ds);
  if (main.error) errors.push(`main: ${main.error}`);
  if (main.spec) seen.add(specKey(main.spec));
  const alternatives: ChartSpec[] = [];
  for (const [i, a] of (Array.isArray(r.alternatives) ? r.alternatives : []).entries()) {
    const v = validateSpec(a, ds);
    if (v.error) errors.push(`alternative ${i + 1}: ${v.error}`);
    else if (v.spec && !seen.has(specKey(v.spec))) {
      seen.add(specKey(v.spec));
      alternatives.push(v.spec);
    }
  }
  return {
    rec: { main: main.spec, alternatives, rationale: typeof r.rationale === "string" ? r.rationale : "" },
    errors,
  };
}
