// human compose (process 1) / human modify (process 4): arrange materials on the table.
import { useRef, useState } from "react";
import { CATEGORY_COLORS, CATEGORY_LABELS, MATERIALS, rgbCss } from "../domain/materials";
import type { Material, PhysicalModel, PlacedBlock } from "../domain/types";
import { BOARD_COLS, BOARD_ROWS, CELL_PX } from "../domain/types";

interface Props {
  model: PhysicalModel;
  onChange(blocks: PlacedBlock[]): void;
}

type DragPayload = { kind: "material"; id: string; rotated: boolean } | { kind: "block"; uid: string; offCol: number; offRow: number };

function fits(blocks: PlacedBlock[], cand: { col: number; row: number; w: number; h: number }, ignoreUid?: string): boolean {
  if (cand.col < 0 || cand.row < 0 || cand.col + cand.w > BOARD_COLS || cand.row + cand.h > BOARD_ROWS) return false;
  return blocks.every(
    (b) => b.uid === ignoreUid || b.col >= cand.col + cand.w || cand.col >= b.col + b.w || b.row >= cand.row + cand.h || cand.row >= b.row + b.h,
  );
}

let uidCounter = 0;
const newUid = () => `b${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

export function Board({ model, onChange }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [rotated, setRotated] = useState(false);
  const [hover, setHover] = useState<{ col: number; row: number; w: number; h: number; ok: boolean } | null>(null);
  const dragRef = useRef<DragPayload | null>(null);

  const cellAt = (e: React.DragEvent) => {
    const r = boardRef.current!.getBoundingClientRect();
    const scale = r.width / (BOARD_COLS * CELL_PX);
    return {
      col: Math.floor((e.clientX - r.left) / (CELL_PX * scale)),
      row: Math.floor((e.clientY - r.top) / (CELL_PX * scale)),
    };
  };

  const candidate = (e: React.DragEvent) => {
    const p = dragRef.current;
    if (!p) return null;
    const { col, row } = cellAt(e);
    if (p.kind === "material") {
      const m = MATERIALS.find((x) => x.id === p.id)!;
      const w = p.rotated ? m.h : m.w, h = p.rotated ? m.w : m.h;
      return { col, row, w, h, ok: fits(model.blocks, { col, row, w, h }) };
    }
    const b = model.blocks.find((x) => x.uid === p.uid)!;
    const c = { col: col - p.offCol, row: row - p.offRow, w: b.w, h: b.h };
    return { ...c, ok: fits(model.blocks, c, b.uid) };
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const p = dragRef.current;
    const c = candidate(e);
    setHover(null);
    dragRef.current = null;
    if (!p || !c || !c.ok) return;
    if (p.kind === "material") {
      const m = MATERIALS.find((x) => x.id === p.id)!;
      onChange([...model.blocks, { uid: newUid(), materialId: m.id, category: m.category, col: c.col, row: c.row, w: c.w, h: c.h }]);
    } else {
      onChange(model.blocks.map((b) => (b.uid === p.uid ? { ...b, col: c.col, row: c.row } : b)));
    }
  };

  const rotateBlock = (b: PlacedBlock) => {
    const c = { col: b.col, row: b.row, w: b.h, h: b.w };
    if (fits(model.blocks, c, b.uid)) onChange(model.blocks.map((x) => (x.uid === b.uid ? { ...x, w: c.w, h: c.h } : x)));
  };

  const trayItem = (m: Material) => {
    const w = rotated ? m.h : m.w, h = rotated ? m.w : m.h;
    return (
      <div
        key={m.id}
        className="tray-item"
        draggable
        onDragStart={(e) => {
          dragRef.current = { kind: "material", id: m.id, rotated };
          e.dataTransfer.effectAllowed = "copy";
          e.dataTransfer.setData("text/plain", m.id);
        }}
        title={`${CATEGORY_LABELS[m.category]} — ${m.label} (${w}×${h})`}
      >
        <div className="tray-swatch" style={{ width: w * 14, height: h * 14, background: rgbCss(CATEGORY_COLORS[m.category]) }} />
        <span>{m.label}</span>
      </div>
    );
  };

  return (
    <div className="board-wrap">
      <div className="tray">
        <div className="tray-head">
          <strong>Materials</strong>
          <label className="small"><input type="checkbox" checked={rotated} onChange={(e) => setRotated(e.target.checked)} /> rotate 90°</label>
        </div>
        <div className="tray-items">{MATERIALS.map(trayItem)}</div>
      </div>
      <div
        ref={boardRef}
        className="board"
        style={{ aspectRatio: `${BOARD_COLS} / ${BOARD_ROWS}` }}
        onDragOver={(e) => { e.preventDefault(); setHover(candidate(e)); }}
        onDragLeave={() => setHover(null)}
        onDrop={onDrop}
      >
        {model.blocks.map((b) => (
          <div
            key={b.uid}
            className="block"
            draggable
            onDragStart={(e) => {
              const r = boardRef.current!.getBoundingClientRect();
              const scale = r.width / (BOARD_COLS * CELL_PX);
              const col = Math.floor((e.clientX - r.left) / (CELL_PX * scale));
              const row = Math.floor((e.clientY - r.top) / (CELL_PX * scale));
              dragRef.current = { kind: "block", uid: b.uid, offCol: col - b.col, offRow: row - b.row };
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", b.uid);
            }}
            onDoubleClick={() => rotateBlock(b)}
            onContextMenu={(e) => { e.preventDefault(); onChange(model.blocks.filter((x) => x.uid !== b.uid)); }}
            title="Drag to move · double-click to rotate · right-click to remove"
            style={{
              left: `${(b.col / BOARD_COLS) * 100}%`,
              top: `${(b.row / BOARD_ROWS) * 100}%`,
              width: `${(b.w / BOARD_COLS) * 100}%`,
              height: `${(b.h / BOARD_ROWS) * 100}%`,
              background: rgbCss(CATEGORY_COLORS[b.category]),
            }}
          />
        ))}
        {hover && (
          <div
            className={`ghost ${hover.ok ? "ok" : "bad"}`}
            style={{
              left: `${(hover.col / BOARD_COLS) * 100}%`,
              top: `${(hover.row / BOARD_ROWS) * 100}%`,
              width: `${(hover.w / BOARD_COLS) * 100}%`,
              height: `${(hover.h / BOARD_ROWS) * 100}%`,
            }}
          />
        )}
      </div>
      <p className="hint">Drag pieces onto the table. Drag to move, double-click to rotate, right-click to remove.</p>
    </div>
  );
}
