// tool_2 match: deterministic search of the built-in dataset catalog with a data request.
import type { DataRequest, Outline, Table } from "../../shared/types.js";
import { CATALOG, type CatalogEntry } from "../catalog/datasets.js";
import { tokenize } from "./tfidf.js";

export function scoreEntry(entry: CatalogEntry, terms: string[]): number {
  const hay = new Set(tokenize([entry.name, entry.description, entry.tags.join(" "), entry.columns.join(" ").replace(/_/g, " ")].join(" ")));
  return terms.reduce((s, t) => s + (hay.has(t) ? 1 : 0), 0);
}

/** Pick columns named in the request (case-insensitive, partial match); keep all if none match. */
export function projectColumns(table: Table, wanted: string[]): Table {
  const lower = wanted.map((w) => w.toLowerCase().trim()).filter(Boolean);
  const cols = table.columns.filter((c) => lower.some((w) => c.toLowerCase().includes(w) || w.includes(c.toLowerCase())));
  const columns = cols.length ? cols : table.columns;
  return { ...table, columns, rows: table.rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]]))) };
}

/** r7 + r15 → r16 (also returns the ranking so the UI can show why). */
export function tool2MatchCatalog(outline: Outline | undefined, request: DataRequest): { table: Table; ranking: { name: string; score: number }[] } {
  const requestTerms = tokenize([request.question, ...request.keywords].join(" "));
  const outlineTerms = tokenize(outline ? outline.sections.map((s) => s.dataNeed).join(" ") : "");
  const ranking = CATALOG.map((e) => ({ name: e.name, score: 2 * scoreEntry(e, requestTerms) + scoreEntry(e, outlineTerms) })).sort((a, b) => b.score - a.score);
  const best = CATALOG.find((e) => e.name === ranking[0].name)!;
  const table = projectColumns({ name: best.name, source: best.source, columns: best.columns, rows: best.rows }, request.columns);
  return { table: { ...table, rows: table.rows.slice(0, request.maxRows) }, ranking };
}

export const listCatalog = () => CATALOG.map(({ name, source, description, columns, rows }) => ({ name, source, description, columns, rowCount: rows.length }));
