// Process 3: r5_2 shown for [human modify]; committing closes the loop back to (r5 + r7).
import type { Cell, Table } from "../../../shared/types.ts";
import DataTable from "./DataTable.tsx";

interface Props {
  before: Table;
  preview: Table;
  description: string;
  onEdit: (t: Table) => void;
  onCommit: () => void;
  onDiscard: () => void;
}

export default function OperationPreview({ before, preview, description, onEdit, onCommit, onDiscard }: Props) {
  const added = preview.columns.filter((c) => !before.columns.includes(c));
  const removed = before.columns.filter((c) => !preview.columns.includes(c));
  const setCell = (i: number, c: string, v: Cell) => onEdit({ ...preview, rows: preview.rows.map((r, j) => (j === i ? { ...r, [c]: v } : r)) });
  return (
    <section className="card preview">
      <div className="row between">
        <h3>
          Result <code>r5_2</code> — <span className="muted">{description}</span>
        </h3>
        <div className="row gap">
          <button className="ghost" onClick={onDiscard}>Discard</button>
          <button className="primary" onClick={onCommit}>Commit &amp; re-render dashboard</button>
        </div>
      </div>
      <p className="muted small">
        {before.rows.length} → {preview.rows.length} rows
        {added.length > 0 && ` · added ${added.join(", ")}`}
        {removed.length > 0 && ` · removed ${removed.join(", ")}`}
        {" · edit cells or remove rows before committing."}
      </p>
      <DataTable
        table={preview}
        highlight={added}
        editable
        onCellEdit={setCell}
        onDeleteRow={(i) => onEdit({ ...preview, rows: preview.rows.filter((_, j) => j !== i) })}
        maxHeight={300}
      />
    </section>
  );
}
