// Process 6, [tool_1 compose]: (predictions_1) + (cluster_assignments_1) + (export_request_1) -> (export_table_1)
import type { ClusterAssignment, ExportRequest, ExportRow, PredictionRow } from "../types";

export function composeExportTable(rows: PredictionRow[], clusters: ClusterAssignment[]): ExportRow[] {
  const clusterOf = new Map(clusters.map((c) => [c.promptId, c.cluster]));
  return rows.map((r) => ({ ...r, cluster: (clusterOf.get(r.promptId) ?? -1) + 1 }));
}

const COLUMNS: (keyof ExportRow)[] = ["promptId", "prompt", "template", "value", "cluster", "rank", "word", "probability"];

function csvCell(v: unknown): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function serializeExport(table: ExportRow[], format: ExportRequest): { body: string; mime: string; ext: string } {
  if (format === "json") return { body: JSON.stringify(table, null, 2), mime: "application/json", ext: "json" };
  const lines = [COLUMNS.join(","), ...table.map((r) => COLUMNS.map((c) => csvCell(r[c])).join(","))];
  return { body: lines.join("\n"), mime: "text/csv", ext: "csv" };
}

export function download(body: string, mime: string, filename: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
