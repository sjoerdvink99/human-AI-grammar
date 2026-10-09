// Client side of the two [model select] operations. The provider itself lives in server/model.mjs.
import type { ChartSpec, Dataset, Intent, Recommendation, Visual } from "./types";
import { validateRecommendation } from "./tools/validate";

export interface ContextChart {
  role: string;
  description: string;
}

export function summarizeDataset(ds: Dataset) {
  return {
    name: ds.name,
    rowCount: ds.rows.length,
    fields: ds.fields.map((f) => {
      const vals = ds.rows.map((r) => r[f.name]).filter((v) => v !== null);
      const out: { name: string; type: string; distinct?: number; range?: string } = { name: f.name, type: f.type };
      if (f.type === "string") out.distinct = new Set(vals).size;
      else if (vals.length) {
        const nums = vals as number[];
        const lo = Math.min(...nums), hi = Math.max(...nums);
        out.range = f.type === "date" ? `${new Date(lo).toISOString().slice(0, 10)} … ${new Date(hi).toISOString().slice(0, 10)}` : `${lo} … ${hi}`;
      }
      return out;
    }),
    sample: ds.rows.slice(0, 5).map((r) => {
      const o: Record<string, unknown> = {};
      for (const f of ds.fields) o[f.name] = f.type === "date" && typeof r[f.name] === "number" ? new Date(r[f.name] as number).toISOString().slice(0, 10) : r[f.name];
      return o;
    }),
  };
}

/** Visual artifacts are passed to the model as textual descriptions of what they show. */
export function describeVisual(v: Visual): string {
  const s = v.spec;
  const series = v.data.series.map((x) => x.key).slice(0, 10).join(", ");
  const edits = Object.keys(v.overrides).length ? ` (layout edited by the user, version ${v.version})` : "";
  return `"${s.title}" — ${s.mark} chart, x=${s.x}, y=${s.y ?? "count"} (${s.aggregate}), color=${s.color ?? "none"}; series shown: ${series}${s.note ? `; ${s.note}` : ""}${edits}`;
}

async function post(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.raw;
}

/** [model select] (r1 + r2 + r5_2 + r8) → r9_1, validated; retried once with the validation errors. */
export async function selectInitial(ds: Dataset, intent: Intent, context: ContextChart[]): Promise<Recommendation> {
  const body = { intent, dataset: summarizeDataset(ds), context };
  let raw = await post("/api/select", body);
  let { rec, errors } = validateRecommendation(raw, ds);
  if (!rec.main || rec.alternatives.length === 0) {
    raw = await post("/api/select", { ...body, feedback: errors.join("; ") || "main chart or alternatives missing" });
    ({ rec, errors } = validateRecommendation(raw, ds));
  }
  if (!rec.main) throw new Error(`The model did not return a valid main chart: ${errors.join("; ")}`);
  return rec;
}

/** [model select] (r1 + r5_2 + r10 + r11*) → r9_2 */
export async function selectMore(ds: Dataset, intent: Intent, context: ContextChart[], existing: ChartSpec[]): Promise<Recommendation> {
  const raw = await post("/api/select-more", { intent, dataset: summarizeDataset(ds), context, existing });
  return validateRecommendation({ ...(raw as object), main: undefined }, ds, existing).rec;
}
