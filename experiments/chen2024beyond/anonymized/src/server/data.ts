// Dataset store: bundled sample plus user uploads (in memory).
import { readFileSync } from "node:fs";
import type { DatasetInfo } from "../shared/types";

export type Row = Record<string, string | number | boolean>;
export interface Dataset { info: DatasetInfo; rows: Row[] }

const datasets = new Map<string, Dataset>();

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

export function parseCsv(text: string, id: string, name: string): Dataset {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) throw new Error("CSV needs a header and at least one row");
  const header = splitCsvLine(lines[0]).map((h) => h.trim());
  const raw = lines.slice(1).map(splitCsvLine);
  const types = header.map((_, j) => {
    const vals = raw.map((r) => (r[j] ?? "").trim()).filter((v) => v !== "");
    if (vals.length && vals.every((v) => v === "true" || v === "false")) return "boolean" as const;
    if (vals.length && vals.every((v) => !isNaN(Number(v)))) return "number" as const;
    return "string" as const;
  });
  const rows: Row[] = raw.map((r) => {
    const o: Row = {};
    header.forEach((h, j) => {
      const v = (r[j] ?? "").trim();
      o[h] = types[j] === "number" ? Number(v) : types[j] === "boolean" ? v === "true" : v;
    });
    return o;
  });
  const columns = header.map((h, j) => ({
    name: h,
    type: types[j],
    examples: [...new Set(rows.map((r) => String(r[h])))].slice(0, 6),
  }));
  return { info: { id, name, rowCount: rows.length, columns }, rows };
}

export function addDataset(ds: Dataset) { datasets.set(ds.info.id, ds); }
export function getDataset(id: string): Dataset {
  const d = datasets.get(id);
  if (!d) throw new Error(`Unknown dataset ${id}`);
  return d;
}
export function listDatasets(): DatasetInfo[] { return [...datasets.values()].map((d) => d.info); }

addDataset(parseCsv(readFileSync(new URL("../../data/cafe_sales.csv", import.meta.url), "utf8"), "cafe_sales", "Café sales (sample, Jun–Aug 2026)"));
