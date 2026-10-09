import type { Cell, Table } from "../../../shared/types.ts";

export function isNumeric(v: Cell): boolean {
  if (v === null || v === "") return false;
  return typeof v === "number" || (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)));
}

/** Quantitative if ≥90% of non-empty cells are numeric and there are > 0 of them. */
export function columnKind(table: Table, column: string): "quantitative" | "nominal" {
  const vals = table.rows.map((r) => r[column]).filter((v) => v !== null && v !== "");
  if (!vals.length) return "nominal";
  const num = vals.filter(isNumeric).length;
  return num / vals.length >= 0.9 ? "quantitative" : "nominal";
}

export function toNumber(v: Cell): number | null {
  return isNumeric(v) ? Number(v) : null;
}
