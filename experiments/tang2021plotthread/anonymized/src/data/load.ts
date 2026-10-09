import Papa from "papaparse";
import type { Dataset, Field, FieldType, Row } from "../types";

const MAX_ROWS = 20000;

function isDateString(v: string): boolean {
  return /^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+Z?)?$/.test(v) && !Number.isNaN(Date.parse(v));
}

/** Infer field types and coerce values so the dataset (r1) is a typed record. */
export function toDataset(name: string, raw: Record<string, unknown>[]): Dataset {
  if (!raw.length) throw new Error("The file contains no rows.");
  const rows0 = raw.slice(0, MAX_ROWS);
  const names = Object.keys(rows0[0]).filter((n) => n.trim() !== "");
  const fields: Field[] = names.map((name) => {
    const vals = rows0.map((r) => r[name]).filter((v) => v !== null && v !== undefined && v !== "");
    let type: FieldType = "string";
    if (vals.length && vals.every((v) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)))))
      type = "number";
    else if (vals.length && vals.every((v) => typeof v === "string" && isDateString(v))) type = "date";
    return { name, type };
  });
  const rows: Row[] = rows0.map((r) => {
    const out: Row = {};
    for (const f of fields) {
      const v = r[f.name];
      if (v === null || v === undefined || v === "") out[f.name] = null;
      else if (f.type === "number") out[f.name] = Number(v);
      else if (f.type === "date") out[f.name] = Date.parse(String(v));
      else out[f.name] = String(v);
    }
    return out;
  });
  return { name, fields, rows };
}

export async function loadFile(file: File): Promise<Dataset> {
  const text = await file.text();
  if (file.name.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed) ? parsed : parsed.rows ?? parsed.data;
    if (!Array.isArray(arr)) throw new Error("JSON must be an array of objects (or {rows: [...]}).");
    return toDataset(file.name, arr);
  }
  const res = Papa.parse<Record<string, unknown>>(text, { header: true, dynamicTyping: true, skipEmptyLines: true });
  return toDataset(file.name, res.data);
}
