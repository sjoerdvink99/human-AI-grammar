// Process 2, [human select]: r5 -> r6 (fields picked by clicking r5's column headers)
import type { FieldSelection } from "../../../shared/types.ts";

export type Slot = "x" | "y" | "color";
const MARKS: { id: FieldSelection["mark"]; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "histogram", label: "Histogram" },
  { id: "point", label: "Scatter" },
  { id: "line", label: "Line" },
  { id: "boxplot", label: "Box" },
];

interface Props {
  fields: FieldSelection;
  columns: string[];
  activeSlot: Slot;
  onSlot: (s: Slot) => void;
  onChange: (f: FieldSelection) => void;
  editing: boolean;
  onCompose: () => void;
  onCancelEdit: () => void;
}

export default function FieldPicker({ fields, columns, activeSlot, onSlot, onChange, editing, onCompose, onCancelEdit }: Props) {
  const set = (patch: Partial<FieldSelection>) => onChange({ ...fields, ...patch });
  const needsY = fields.mark === "point" || fields.mark === "boxplot";
  return (
    <div className="picker">
      <h3>{editing ? "Edit chart" : "New chart"} <code>r6</code></h3>
      <div className="segmented wrap">
        {MARKS.map((m) => (
          <button key={m.id} className={fields.mark === m.id ? "on" : ""} onClick={() => set({ mark: m.id })}>{m.label}</button>
        ))}
      </div>
      <p className="muted small">Pick a slot, then click a column header in the table below.</p>
      {(["x", "y", "color"] as Slot[]).map((slot) => (
        <div key={slot} className={`slot ${activeSlot === slot ? "active" : ""}`} onClick={() => onSlot(slot)}>
          <span className="slot-name">{slot}{slot === "y" && needsY ? "*" : ""}</span>
          <select value={fields[slot] ?? ""} onChange={(e) => set({ [slot]: e.target.value || null } as Partial<FieldSelection>)} onClick={(e) => e.stopPropagation()}>
            <option value="">—</option>
            {columns.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
      ))}
      {(fields.mark === "bar" || fields.mark === "line") && (
        <div className="slot">
          <span className="slot-name">agg</span>
          <select value={fields.aggregate} onChange={(e) => set({ aggregate: e.target.value as FieldSelection["aggregate"] })}>
            {["count", "mean", "median", "sum", "none"].map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
      )}
      <div className="row gap">
        <button className="primary" disabled={!fields.x} onClick={onCompose}>{editing ? "Update panel" : "Add to layout"}</button>
        {editing && <button className="ghost" onClick={onCancelEdit}>Done</button>}
      </div>
    </div>
  );
}
