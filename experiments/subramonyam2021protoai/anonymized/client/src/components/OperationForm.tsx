// Process 3, [human specify]: -> r11 ; then [tool execute]: (r5_1 + r11) -> r5_2
import type { DataOperation, Table } from "../../../shared/types.ts";
import { validateOperation } from "../tools/execute.ts";

const OPS: DataOperation["op"][] = ["filter", "sort", "derive", "drop"];
const OPERATORS: DataOperation["operator"][] = ["==", "!=", ">", ">=", "<", "<=", "contains", "is empty", "not empty"];

export default function OperationForm({ op, table, onChange, onExecute }: { op: DataOperation; table: Table; onChange: (o: DataOperation) => void; onExecute: () => void }) {
  const set = (patch: Partial<DataOperation>) => onChange({ ...op, ...patch });
  const err = validateOperation(table, op);
  const columnSelect = (
    <select value={op.column} onChange={(e) => set({ column: e.target.value })}>
      <option value="">column…</option>
      {table.columns.map((c) => <option key={c}>{c}</option>)}
    </select>
  );
  return (
    <div className="side-block">
      <h3>Data operation <code>r11</code></h3>
      <div className="segmented wrap">
        {OPS.map((o) => <button key={o} className={op.op === o ? "on" : ""} onClick={() => set({ op: o })}>{o}</button>)}
      </div>
      {op.op === "filter" && (
        <div className="op-row">
          {columnSelect}
          <select value={op.operator} onChange={(e) => set({ operator: e.target.value as DataOperation["operator"] })}>
            {OPERATORS.map((o) => <option key={o}>{o}</option>)}
          </select>
          {!op.operator.includes("empty") && <input value={op.value} placeholder="value" onChange={(e) => set({ value: e.target.value })} />}
        </div>
      )}
      {op.op === "sort" && (
        <div className="op-row">
          {columnSelect}
          <select value={op.direction} onChange={(e) => set({ direction: e.target.value as "asc" | "desc" })}>
            <option value="asc">ascending</option>
            <option value="desc">descending</option>
          </select>
        </div>
      )}
      {op.op === "drop" && <div className="op-row">{columnSelect}</div>}
      {op.op === "derive" && (
        <div className="op-col">
          <input value={op.newColumn} placeholder="new column name" onChange={(e) => set({ newColumn: e.target.value })} />
          <input value={op.expression} placeholder="e.g. quality - rating   or   len(review)" onChange={(e) => set({ expression: e.target.value })} />
          <span className="muted small">Arithmetic on numeric columns: + − × ÷, parentheses, len(col). Use [col name] for names with spaces.</span>
        </div>
      )}
      <button className="primary" disabled={!!err} onClick={onExecute} title={err ?? ""}>Run operation</button>
      {err && (op.column || op.expression || op.newColumn) && <div className="muted small">{err}</div>}
    </div>
  );
}
