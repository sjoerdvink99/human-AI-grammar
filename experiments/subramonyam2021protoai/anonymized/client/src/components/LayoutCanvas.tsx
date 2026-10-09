// Process 2, [human compose]: r6 -> r7, and the canvas on which process 3 renders r8* + r9.
import { useState } from "react";
import type { ChartLabel, Layout, Panel } from "../../../shared/types.ts";
import type { VegaLiteSpec } from "../tools/translate.ts";
import VegaChart from "./VegaChart.tsx";
import { movePanel, resizePanel } from "./layoutUtils.ts";

const ROW_H = 220;

interface Props {
  layout: Layout;
  charts: { panelId: string; spec: VegaLiteSpec | { error: string } }[]; // r8*
  labels: ChartLabel[]; // r9
  editingPanelId: string | null;
  onChange: (l: Layout) => void;
  onEdit: (id: string) => void;
}

export default function LayoutCanvas({ layout, charts, labels, editingPanelId, onChange, onEdit }: Props) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [hover, setHover] = useState<{ col: number; row: number } | null>(null);
  const rows = Math.max(0, ...layout.panels.map((p) => p.row + p.h)) + 1;
  const dragged = layout.panels.find((p) => p.id === dragging);

  const cells = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < layout.columns; col++) {
      const inGhost = dragged && hover && col >= hover.col && col < hover.col + dragged.w && row >= hover.row && row < hover.row + dragged.h;
      cells.push(
        <div
          key={`${col}-${row}`}
          className={`cell ${inGhost ? "ghost" : ""}`}
          style={{ gridColumn: col + 1, gridRow: row + 1 }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!hover || hover.col !== col || hover.row !== row) setHover({ col, row });
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragging) onChange(movePanel(layout, dragging, col, row));
            setDragging(null);
            setHover(null);
          }}
        />,
      );
    }

  const panelLabels = (p: Panel) => labels.filter((l) => l.panelId === p.id);

  return (
    <div className="canvas" style={{ gridTemplateColumns: `repeat(${layout.columns}, 1fr)`, gridAutoRows: ROW_H }}>
      {cells}
      {layout.panels.length === 0 && <div className="empty-canvas">Build a chart on the left and add it to the layout.</div>}
      {layout.panels.map((p) => {
        const chart = charts.find((c) => c.panelId === p.id);
        return (
          <div
            key={p.id}
            className={`panel ${editingPanelId === p.id ? "editing" : ""} ${dragging === p.id ? "dragging" : ""}`}
            style={{ gridColumn: `${p.col + 1} / span ${p.w}`, gridRow: `${p.row + 1} / span ${p.h}`, pointerEvents: dragging && dragging !== p.id ? "none" : undefined }}
          >
            <div
              className="panel-head"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/plain", p.id);
                setDragging(p.id);
              }}
              onDragEnd={() => {
                setDragging(null);
                setHover(null);
              }}
              title="Drag to move"
            >
              <span className="grip">⠿</span>
              <input
                className="title"
                value={p.title}
                onChange={(e) => onChange({ ...layout, panels: layout.panels.map((x) => (x.id === p.id ? { ...x, title: e.target.value } : x)) })}
              />
              <div className="panel-tools">
                <button className="icon" title="Narrower" onClick={() => onChange(resizePanel(layout, p.id, -1, 0))}>◂</button>
                <button className="icon" title="Wider" onClick={() => onChange(resizePanel(layout, p.id, 1, 0))}>▸</button>
                <button className="icon" title="Shorter" onClick={() => onChange(resizePanel(layout, p.id, 0, -1))}>▴</button>
                <button className="icon" title="Taller" onClick={() => onChange(resizePanel(layout, p.id, 0, 1))}>▾</button>
                <button className="icon" title="Edit fields" onClick={() => onEdit(p.id)}>✎</button>
                <button className="icon" title="Remove" onClick={() => onChange({ ...layout, panels: layout.panels.filter((x) => x.id !== p.id) })}>×</button>
              </div>
            </div>
            <div className="panel-body">
              {chart && "error" in chart.spec ? <div className="muted centered">{chart.spec.error}</div> : chart && <VegaChart spec={chart.spec} />}
            </div>
            {panelLabels(p).length > 0 && (
              <div className="labels" title="r9 — labels assigned by the tool">
                {panelLabels(p).map((l, i) => (
                  <span key={i} className="label-chip"><b>{l.label}</b> {l.value}</span>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
