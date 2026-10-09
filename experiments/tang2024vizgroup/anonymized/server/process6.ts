// Process 6: (r17)* + (r24)* -> [human select] -> (r25) -> [human modify] -> (r26) -> [tool_3 execute] -> (r27)*
// The human steps live in client/SlicesView.tsx; this is the [tool_3 execute] step.
import { applySlice, newId, withTopics } from "../shared/slices";
import type { ResultRow, SavedSlice, SliceFilter, SliceSpec } from "../shared/types";

const FIELDS: SliceFilter["field"][] = ["verdict", "topic", "configName", "exampleId", "latencyMs", "outputLength", "id"];
const OPS: SliceFilter["op"][] = ["eq", "neq", "gte", "lte", "in"];

export function validateSlice(spec: SliceSpec): string | null {
  if (!spec.name?.trim()) return "slice needs a name";
  if (!Array.isArray(spec.filters) || spec.filters.length === 0) return "slice needs at least one filter";
  for (const f of spec.filters) {
    if (!FIELDS.includes(f.field)) return `unknown field ${f.field}`;
    if (!OPS.includes(f.op)) return `unknown operator ${f.op}`;
    if ((f.op === "gte" || f.op === "lte") && !Number.isFinite(Number(f.value))) return `${f.field} ${f.op} needs a number`;
    if (f.op === "in" && !Array.isArray(f.value)) return `${f.field} in needs a list`;
  }
  return null;
}

/** [tool_3 execute]: validate the edited slice r26, apply it to the table, and add it to r27. */
export function executeSlice_tool3(spec: SliceSpec, table: ResultRow[], existing: SavedSlice[], topics = null as Parameters<typeof withTopics>[1]): SavedSlice[] {
  const err = validateSlice(spec);
  if (err) throw new Error(err);
  const rows = applySlice(withTopics(table, topics), spec.filters);
  const saved: SavedSlice = { ...spec, id: newId("slice"), rowIds: rows.map((r) => r.id), createdAt: new Date().toISOString() };
  return [...existing, saved];
}
