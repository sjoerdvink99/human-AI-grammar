import type { ChartSelection, ResultRow, SliceFilter, SliceSpec, TopicState } from "./types";

/** Joins r10 topic labels onto r6 rows (state r6 + r10 used together). */
export function withTopics(table: ResultRow[], topics: TopicState | null): ResultRow[] {
  if (!topics) return table;
  return table.map((r) => ({ ...r, topic: topics.topicLabels[r.exampleId] ?? r.topic }));
}

export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function matchFilter(row: ResultRow, f: SliceFilter): boolean {
  const v = (row as unknown as Record<string, unknown>)[f.field];
  switch (f.op) {
    case "eq":
      return String(v) === String(f.value);
    case "neq":
      return String(v) !== String(f.value);
    case "gte":
      return typeof v === "number" && v >= Number(f.value);
    case "lte":
      return typeof v === "number" && v <= Number(f.value);
    case "in":
      return Array.isArray(f.value) && f.value.map(String).includes(String(v));
  }
}

export function applySlice(rows: ResultRow[], filters: SliceFilter[]): ResultRow[] {
  return rows.filter((r) => filters.every((f) => matchFilter(r, f)));
}

export function describeFilter(f: SliceFilter): string {
  const val = Array.isArray(f.value) ? `[${f.value.length} items]` : String(f.value);
  const op = { eq: "=", neq: "≠", gte: "≥", lte: "≤", in: "∈" }[f.op];
  return `${f.field} ${op} ${val}`;
}

/**
 * Process 4, [tool_3 compose]: r13 + r6 + r16 → r17 candidate slices.
 * Composes several candidate slice definitions from one chart selection.
 */
export function composeCandidateSlices_tool3(sel: ChartSelection, table: ResultRow[]): SliceSpec[] {
  const out: SliceSpec[] = [];
  const mk = (name: string, filters: SliceFilter[]): SliceSpec => ({
    id: newId("cand"),
    name,
    filters,
    source: "chart",
  });
  if (sel.kind === "group" && sel.groupValue !== undefined) {
    const base: SliceFilter = { field: sel.groupField, op: "eq", value: sel.groupValue };
    out.push(mk(`${sel.groupField} = ${sel.groupValue}`, [base]));
    if (sel.groupField !== "verdict") {
      out.push(mk(`${sel.groupValue} · failing`, [base, { field: "verdict", op: "neq", value: "pass" }]));
    }
    const configs = [...new Set(table.map((r) => r.configName))];
    if (sel.groupField !== "configName") {
      for (const c of configs) {
        out.push(mk(`${sel.groupValue} · ${c}`, [base, { field: "configName", op: "eq", value: c }]));
      }
    }
  } else if (sel.kind === "brush" && sel.xField && sel.yField && sel.xRange && sel.yRange) {
    const range: SliceFilter[] = [
      { field: sel.xField, op: "gte", value: round(sel.xRange[0]) },
      { field: sel.xField, op: "lte", value: round(sel.xRange[1]) },
      { field: sel.yField, op: "gte", value: round(sel.yRange[0]) },
      { field: sel.yField, op: "lte", value: round(sel.yRange[1]) },
    ];
    out.push(mk(`Region ${sel.xField}×${sel.yField}`, range));
    out.push(mk(`Region · failing`, [...range, { field: "verdict", op: "neq", value: "pass" }]));
    if (sel.rowIds?.length) {
      out.push(mk(`Exact ${sel.rowIds.length} brushed rows`, [{ field: "id", op: "in", value: sel.rowIds }]));
      const topics = [...new Set(table.filter((r) => sel.rowIds!.includes(r.id)).map((r) => r.topic).filter(Boolean))] as string[];
      if (topics.length > 0 && topics.length <= 3) {
        out.push(mk(`Topics in region: ${topics.join(", ")}`, [{ field: "topic", op: "in", value: topics }]));
      }
    }
  }
  return out;
}

const round = (n: number) => Math.round(n * 100) / 100;
