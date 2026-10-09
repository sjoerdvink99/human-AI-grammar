// [tool execute] (P4): run a candidate's code over every row of the dataset in an isolated VM context.
import vm from "node:vm";
import type { Dataset, ExecutionResult, OperationalizeRequest } from "../src/shared/types";

const PER_ROW_TIMEOUT_MS = 50;
const MAX_ROWS = 5000;

export function executeCandidate(code: string, ds: Dataset, outputType: OperationalizeRequest["outputType"]): ExecutionResult {
  let script: vm.Script;
  try {
    script = new vm.Script(`(function(row){\n${code}\n})(row)`);
  } catch (e) {
    return { ok: false, error: `Syntax error: ${(e as Error).message}`, values: [], errorsPerRow: 0, summary: "" };
  }
  const values: ExecutionResult["values"] = [];
  let errors = 0;
  let firstError = "";
  const rows = ds.rows.slice(0, MAX_ROWS);
  const ctx = vm.createContext({ row: {}, Math, Number, String, Boolean, parseFloat, parseInt, isNaN });
  for (const r of rows) {
    const row: Record<string, string | number> = {};
    ds.columns.forEach((c, i) => {
      const v = r[i] ?? "";
      const n = Number(v);
      row[c] = v !== "" && Number.isFinite(n) ? n : v;
    });
    try {
      ctx.row = Object.freeze(row);
      const v = script.runInContext(ctx, { timeout: PER_ROW_TIMEOUT_MS });
      values.push(coerce(v, outputType));
    } catch (e) {
      errors++;
      if (!firstError) firstError = (e as Error).message;
      values.push(null);
    }
  }
  const nonNull = values.filter((v) => v !== null);
  const ok = rows.length > 0 && errors / rows.length < 0.2 && nonNull.length > 0;
  return {
    ok,
    error: ok ? undefined : firstError || (nonNull.length === 0 ? "Code returned no usable values" : "Too many row errors"),
    values,
    errorsPerRow: errors,
    summary: summarize(nonNull, outputType),
  };
}

function coerce(v: unknown, t: OperationalizeRequest["outputType"]): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (t === "number") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  if (t === "boolean") return Boolean(v);
  return String(v);
}

function summarize(vals: (string | number | boolean | null)[], t: OperationalizeRequest["outputType"]): string {
  if (vals.length === 0) return "no values";
  if (t === "number") {
    const n = vals as number[];
    const mean = n.reduce((a, b) => a + b, 0) / n.length;
    return `${n.length} values; min ${Math.min(...n).toFixed(2)}, max ${Math.max(...n).toFixed(2)}, mean ${mean.toFixed(2)}`;
  }
  const counts = new Map<string, number>();
  vals.forEach((v) => counts.set(String(v), (counts.get(String(v)) ?? 0) + 1));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k, c]) => `${k}: ${c}`)
    .join(", ");
}
