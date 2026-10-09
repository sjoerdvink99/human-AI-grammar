// Processes 2 and 3 share this view: r5 + r6 + r7 (compose) and r8* + r9 + r10 + r11 + r5_2 (explore loop).
import { useMemo, useState, type Dispatch } from "react";
import Papa from "papaparse";
import type { Panel, Table } from "../../../shared/types.ts";
import type { Action, AppState } from "../state.ts";
import { emptyFieldSelection } from "../state.ts";
import { translateLayout } from "../tools/translate.ts";
import { assignLabels } from "../tools/assign.ts";
import { describeOperation, executeOperation } from "../tools/execute.ts";
import FieldPicker, { type Slot } from "./FieldPicker.tsx";
import LayoutCanvas from "./LayoutCanvas.tsx";
import DataTable from "./DataTable.tsx";
import ReviewPanel from "./ReviewPanel.tsx";
import OperationForm from "./OperationForm.tsx";
import OperationPreview from "./OperationPreview.tsx";
import { download } from "./DataDictionary.tsx";
import { findSlot } from "./layoutUtils.ts";

const newId = () => Math.random().toString(36).slice(2, 9);

function defaultTitle(p: Panel["fields"]): string {
  if (p.mark === "histogram") return `Distribution of ${p.x}`;
  if (p.mark === "point") return `${p.y} vs ${p.x}`;
  if (p.mark === "boxplot") return `${p.y} by ${p.x}`;
  const y = p.aggregate === "count" || !p.y ? "count" : `${p.aggregate} ${p.y}`;
  return `${y} by ${p.x}${p.color ? ` and ${p.color}` : ""}`;
}

export default function DashboardView({ state, dispatch, table }: { state: AppState; dispatch: Dispatch<Action>; table: Table }) {
  const [slot, setSlot] = useState<Slot>("x");
  const [previewEdited, setPreviewEdited] = useState(false);
  const [opError, setOpError] = useState<string | null>(null);
  const [lastOp, setLastOp] = useState("");
  const fields = state.fieldSelection;

  // [tool translate] r5 + r7 -> r8*, and [tool assign] -> r9. Re-run whenever r5 or r7 changes.
  const charts = useMemo(() => translateLayout(table, state.layout), [table, state.layout]);
  const labels = useMemo(() => assignLabels(table, state.layout), [table, state.layout]);

  const compose = () => {
    if (!fields.x) return;
    if (state.editingPanelId) {
      dispatch({
        type: "setLayout",
        layout: { ...state.layout, panels: state.layout.panels.map((p) => (p.id === state.editingPanelId ? { ...p, fields, title: defaultTitle(fields) } : p)) },
      });
      return;
    }
    const w = 2, h = 1;
    const { col, row } = findSlot(state.layout, w, h);
    const panel: Panel = { id: newId(), title: defaultTitle(fields), fields, col, row, w, h };
    dispatch({ type: "setLayout", layout: { ...state.layout, panels: [...state.layout.panels, panel] } });
    dispatch({ type: "setFieldSelection", fields: { ...emptyFieldSelection, mark: fields.mark } });
    setSlot("x");
  };

  const pickColumn = (c: string) => {
    dispatch({ type: "setFieldSelection", fields: { ...fields, [slot]: c } });
    setSlot(slot === "x" ? "y" : slot === "y" ? "color" : "color");
  };

  const execute = () => {
    try {
      const result = executeOperation(table, state.operation);
      setLastOp(describeOperation(state.operation));
      setPreviewEdited(false);
      setOpError(null);
      dispatch({ type: "setPreview", table: result });
    } catch (e) {
      setOpError((e as Error).message);
    }
  };

  const badges: Record<string, string> = {};
  for (const s of ["x", "y", "color"] as Slot[]) if (fields[s]) badges[fields[s]!] = badges[fields[s]!] ? `${badges[fields[s]!]},${s}` : s;
  const current = state.evaluated.find((v) => v.version === state.currentVersion)!;

  return (
    <div className="dashboard">
      <aside className="left">
        <FieldPicker
          fields={fields}
          columns={table.columns}
          activeSlot={slot}
          onSlot={setSlot}
          onChange={(f) => dispatch({ type: "setFieldSelection", fields: f })}
          editing={!!state.editingPanelId}
          onCompose={compose}
          onCancelEdit={() => {
            dispatch({ type: "editPanel", id: null });
            dispatch({ type: "setFieldSelection", fields: emptyFieldSelection });
          }}
        />
        <div className="side-block">
          <h3>Layout <code>r7</code></h3>
          <p className="muted small">{state.layout.panels.length} panel(s). Drag a panel by its header; use the arrows to resize.</p>
          <button className="ghost" disabled={!state.layout.panels.length} onClick={() => confirm("Remove all panels?") && dispatch({ type: "setLayout", layout: { ...state.layout, panels: [] } })}>
            Clear layout
          </button>
        </div>
      </aside>

      <div className="center">
        <LayoutCanvas
          layout={state.layout}
          charts={charts}
          labels={labels}
          editingPanelId={state.editingPanelId}
          onChange={(layout) => dispatch({ type: "setLayout", layout })}
          onEdit={(id) => dispatch({ type: "editPanel", id })}
        />
        {state.preview && (
          <OperationPreview
            before={table}
            preview={state.preview}
            description={lastOp + (previewEdited ? " + edits" : "")}
            onEdit={(t) => {
              setPreviewEdited(true);
              dispatch({ type: "setPreview", table: t });
            }}
            onDiscard={() => dispatch({ type: "setPreview", table: null })}
            onCommit={() => dispatch({ type: "commitPreview", table: state.preview!, source: `tool execute: ${lastOp}${previewEdited ? " + human edits" : ""}` })}
          />
        )}
        <section className="card">
          <div className="row between">
            <h3>
              Table <code>r5</code> <span className="muted">v{state.currentVersion} · {table.rows.length} rows · click a header to fill the <b>{slot}</b> slot</span>
            </h3>
            <button className="ghost" onClick={() => download(`table_v${state.currentVersion}.csv`, Papa.unparse({ fields: table.columns, data: table.rows.map((r) => table.columns.map((c) => r[c])) }))}>
              Export CSV
            </button>
          </div>
          <DataTable table={table} badges={badges} highlight={Object.keys(badges)} onHeaderClick={pickColumn} maxHeight={320} />
        </section>
      </div>

      <aside className="right">
        <ReviewPanel
          notes={state.notes}
          version={state.currentVersion}
          onAdd={(text) => dispatch({ type: "addNote", text })}
          onDelete={(index) => dispatch({ type: "deleteNote", index })}
        />
        <OperationForm op={state.operation} table={table} onChange={(operation) => dispatch({ type: "setOperation", operation })} onExecute={execute} />
        {opError && <div className="error">{opError}</div>}
        <div className="side-block">
          <h3>Versions</h3>
          <ul className="versions">
            {state.evaluated.map((v) => (
              <li key={v.version} className={v.version === state.currentVersion ? "current" : ""}>
                <button className="link" onClick={() => dispatch({ type: "revertTo", version: v.version })} disabled={v.version === state.currentVersion}>
                  v{v.version}
                </button>
                <span>{v.source}</span>
                <span className="muted small">{v.table.rows.length} rows</span>
              </li>
            ))}
          </ul>
          <p className="muted small">Current: v{current.version}. Click an earlier version to go back to it.</p>
        </div>
      </aside>
    </div>
  );
}
