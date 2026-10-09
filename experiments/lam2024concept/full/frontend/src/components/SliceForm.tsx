import { useState } from "react";
import type { AppState, Filter, SliceOp } from "../types";

interface Props { state: AppState; onSubmit: (name: string, filters: Filter[]) => void; onCancel: () => void }

const META_OPS: [SliceOp, string][] = [["equals", "="], ["not_equals", "≠"], ["contains", "contains"], ["gt", ">"], ["lt", "<"]];
const CONCEPT_OPS: [SliceOp, string][] = [["matches", "matches"], ["not_matches", "does not match"]];

/** Process 4, [human specify] -> slice_filter_1. */
export function SliceForm({ state, onSubmit, onCancel }: Props) {
  const metaCols = state.columns.filter((c) => c !== state.settings.text_col);
  const defaultField = metaCols[0] ?? "text";
  const [name, setName] = useState("");
  const [filters, setFilters] = useState<Filter[]>([{ field: defaultField, op: "equals", value: "" }]);
  const set = (i: number, f: Partial<Filter>) => setFilters(filters.map((x, j) => (j === i ? { ...x, ...f } : x)));
  const isConcept = (f: Filter) => f.field.startsWith("concept:");
  const valuesFor = (col: string) => Array.from(new Set(state.docs.map((d) => d.meta[col] ?? ""))).filter(Boolean).slice(0, 50);

  return (
    <div className="panel detail">
      <h2>New slice</h2>
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Low ratings" /></label>
      <p className="muted small">A text is in the slice when it satisfies all filters.</p>
      {filters.map((f, i) => (
        <div className="filter-row" key={i}>
          <select value={f.field} onChange={(e) => set(i, { field: e.target.value, op: e.target.value.startsWith("concept:") ? "matches" : "equals", value: "" })}>
            <optgroup label="Metadata">
              {metaCols.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="text">text</option>
            </optgroup>
            {state.concepts.length > 0 && (
              <optgroup label="Concepts">
                {state.concepts.map((c) => <option key={c.id} value={`concept:${c.id}`}>{c.name}</option>)}
              </optgroup>
            )}
          </select>
          <select value={f.op} onChange={(e) => set(i, { op: e.target.value as SliceOp })}>
            {(isConcept(f) ? CONCEPT_OPS : META_OPS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {!isConcept(f) && (
            <>
              <input list={`vals-${i}`} value={f.value} onChange={(e) => set(i, { value: e.target.value })} />
              <datalist id={`vals-${i}`}>{f.field !== "text" && valuesFor(f.field).map((v) => <option key={v} value={v} />)}</datalist>
            </>
          )}
          <button className="link" onClick={() => setFilters(filters.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div className="row">
        <button className="link" onClick={() => setFilters([...filters, { field: defaultField, op: "equals", value: "" }])}>+ filter</button>
      </div>
      <div className="row">
        <button className="primary" disabled={!name.trim() || filters.length === 0} onClick={() => onSubmit(name.trim(), filters)}>Add slice</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
