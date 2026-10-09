// tool_2: rule-based insight computation functions.
// The model picks from FUNCTION_CATALOG ([model select] → function_calls); runFunctions executes them.
import type { ComputedInsight, FunctionCall, InsightFunctionName, Review } from "../shared/types.ts";

type NumField = "price" | "rating";
type CatField = "city" | "category" | "hotel";
const NUM_FIELDS: NumField[] = ["price", "rating"];
const CAT_FIELDS: CatField[] = ["city", "category", "hotel"];

export const FUNCTION_CATALOG: { name: InsightFunctionName; description: string; args: Record<string, string> }[] = [
  {
    name: "compare_mean",
    description: "Compare the mean of a numeric field in the selection with the rest of the data.",
    args: { field: "price | rating" },
  },
  {
    name: "correlation",
    description: "Pearson correlation between price and rating within the selection.",
    args: {},
  },
  {
    name: "outliers",
    description: "Reviews in the selection whose numeric field lies more than 2 standard deviations from the selection mean.",
    args: { field: "price | rating" },
  },
  {
    name: "category_share",
    description: "Which value of a categorical field is over-represented in the selection compared with the whole dataset.",
    args: { field: "city | category | hotel" },
  },
  {
    name: "trend",
    description: "Linear trend of a numeric field over time (per month) within the selection.",
    args: { field: "price | rating" },
  },
  {
    name: "extreme_items",
    description: "The k selected reviews with the highest or lowest value of a numeric field.",
    args: { field: "price | rating", direction: "high | low", k: "integer 1-5" },
  },
];

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const std = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const r2 = (x: number) => Math.round(x * 100) / 100;

function numField(v: unknown): NumField {
  return NUM_FIELDS.includes(v as NumField) ? (v as NumField) : "rating";
}
function catField(v: unknown): CatField {
  return CAT_FIELDS.includes(v as CatField) ? (v as CatField) : "city";
}

function compute(call: FunctionCall, sel: Review[], all: Review[], idx: number): ComputedInsight | null {
  const id = `ci${idx}`;
  if (sel.length === 0) return null;
  switch (call.name) {
    case "compare_mean": {
      const f = numField(call.args.field);
      const selIds = new Set(sel.map((r) => r.id));
      const rest = all.filter((r) => !selIds.has(r.id));
      const a = mean(sel.map((r) => r[f]));
      const b = mean(rest.map((r) => r[f]));
      if (!rest.length) return null;
      const diff = a - b;
      return {
        id, function: call.name, args: { field: f }, value: r2(diff), ids: sel.map((r) => r.id),
        description: `Mean ${f} in the selection is ${r2(a)} vs ${r2(b)} for the rest (${diff >= 0 ? "+" : ""}${r2(diff)}, ${r2((diff / b) * 100)}%).`,
      };
    }
    case "correlation": {
      if (sel.length < 4) return null;
      const xs = sel.map((r) => r.price);
      const ys = sel.map((r) => r.rating);
      const mx = mean(xs), my = mean(ys);
      const cov = mean(xs.map((x, i) => (x - mx) * (ys[i] - my)));
      const r = cov / (std(xs) * std(ys) || 1);
      return {
        id, function: call.name, args: {}, value: r2(r), ids: sel.map((r) => r.id),
        description: `Price and rating have a correlation of r = ${r2(r)} within the selection (n = ${sel.length}).`,
      };
    }
    case "outliers": {
      const f = numField(call.args.field);
      const m = mean(sel.map((r) => r[f]));
      const s = std(sel.map((r) => r[f]));
      if (!s) return null;
      const out = sel.filter((r) => Math.abs(r[f] - m) > 2 * s);
      return {
        id, function: call.name, args: { field: f }, value: out.length, ids: out.map((r) => r.id),
        description: out.length
          ? `${out.length} review(s) have unusual ${f} (> 2σ from mean ${r2(m)}): ${out.slice(0, 5).map((r) => `#${r.id} ${r.hotel} (${r[f]})`).join(", ")}.`
          : `No ${f} outliers in the selection (mean ${r2(m)}, σ ${r2(s)}).`,
      };
    }
    case "category_share": {
      const f = catField(call.args.field);
      const count = (rows: Review[]) => rows.reduce<Record<string, number>>((acc, r) => ((acc[r[f]] = (acc[r[f]] ?? 0) + 1), acc), {});
      const cs = count(sel), ca = count(all);
      let best = "", lift = -Infinity;
      for (const k of Object.keys(cs)) {
        const l = cs[k] / sel.length / (ca[k] / all.length);
        if (l > lift) { lift = l; best = k; }
      }
      return {
        id, function: call.name, args: { field: f }, value: r2(lift), ids: sel.filter((r) => r[f] === best).map((r) => r.id),
        description: `${f} "${best}" makes up ${r2((cs[best] / sel.length) * 100)}% of the selection vs ${r2((ca[best] / all.length) * 100)}% overall (lift ${r2(lift)}×).`,
      };
    }
    case "trend": {
      const f = numField(call.args.field);
      if (sel.length < 4) return null;
      const t0 = Date.UTC(2023, 0, 1);
      const xs = sel.map((r) => (Date.parse(r.date) - t0) / (30.44 * 864e5));
      const ys = sel.map((r) => r[f]);
      const mx = mean(xs), my = mean(ys);
      const slope = mean(xs.map((x, i) => (x - mx) * (ys[i] - my))) / (mean(xs.map((x) => (x - mx) ** 2)) || 1);
      return {
        id, function: call.name, args: { field: f }, value: r2(slope * 12), ids: sel.map((r) => r.id),
        description: `${f} changes by ${slope >= 0 ? "+" : ""}${r2(slope * 12)} per year within the selection.`,
      };
    }
    case "extreme_items": {
      const f = numField(call.args.field);
      const dir = call.args.direction === "low" ? "low" : "high";
      const k = Math.max(1, Math.min(5, Number(call.args.k) || 3));
      const sorted = [...sel].sort((a, b) => (dir === "high" ? b[f] - a[f] : a[f] - b[f])).slice(0, k);
      return {
        id, function: call.name, args: { field: f, direction: dir, k }, value: sorted[0]?.[f] ?? NaN, ids: sorted.map((r) => r.id),
        description: `${dir === "high" ? "Highest" : "Lowest"} ${f}: ${sorted.map((r) => `#${r.id} ${r.hotel}, ${r.city} (${r[f]})`).join("; ")}.`,
      };
    }
    default:
      return null;
  }
}

/** [tool_2 execute]: function_calls* → computed_insights* */
export function runFunctions(calls: FunctionCall[], sel: Review[], all: Review[]): ComputedInsight[] {
  return calls.map((c, i) => compute(c, sel, all, i)).filter((x): x is ComputedInsight => x !== null);
}
