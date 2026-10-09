// Validation of generative outputs, enforced where each representation is produced.
import { FUNCTION_NAMES, type FunctionCall, type TrimResult } from "../shared/types.ts";

export function validateFunctionCall(raw: unknown): FunctionCall {
  const r = raw as { name?: unknown; arguments?: Record<string, unknown> };
  if (!r || typeof r.name !== "string" || !(FUNCTION_NAMES as readonly string[]).includes(r.name)) {
    throw new Error(`Invalid function name: ${JSON.stringify(r?.name)}`);
  }
  const a = r.arguments ?? {};
  const args: FunctionCall["arguments"] = {};
  for (const k of ["query", "topic", "instructions"] as const) {
    if (typeof a[k] === "string" && (a[k] as string).trim()) args[k] = (a[k] as string).trim();
  }
  if (r.name === "retrieve_videos" && !args.query) throw new Error("retrieve_videos requires a query");
  return { name: r.name as FunctionCall["name"], arguments: args };
}

/** storyboard_video_order must be a permutation of the timeline's video IDs. Missing IDs are appended, unknown/duplicates dropped. */
export function validateStoryboardOrder(order: unknown, ids: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const x of Array.isArray(order) ? order : []) {
    const n = Number(x);
    if (ids.includes(n) && !seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  for (const id of ids) if (!seen.has(id)) out.push(id);
  return out;
}

/** trim_bounds must satisfy 0 ≤ start < end ≤ duration. */
export function validateTrim(raw: unknown, duration: number): TrimResult {
  const r = raw as { start?: unknown; end?: unknown; rationale?: unknown };
  let start = Number(r?.start);
  let end = Number(r?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error("Trim bounds are not numbers");
  start = Math.max(0, Math.min(start, duration));
  end = Math.max(0, Math.min(end, duration));
  if (end - start < 0.1) throw new Error(`Invalid trim: start ${start.toFixed(2)} s must be before end ${end.toFixed(2)} s`);
  return { start, end, rationale: String(r?.rationale ?? "").trim() };
}
