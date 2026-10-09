// Direct manipulation of a visual artifact:
//   [human select]  → ElementSelection (r6)  — click a chart element (title, plot, legend)
//   [human specify] → DragInstruction  (r7)  — drag it (move) or its corner handle (resize)
//   [human modify]  → new version of the visual (r5_1 → r5_2, r15 → r16) — "Apply edit"
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { ChartElementId, DragInstruction, ElementSelection, Visual } from "../types";
import { ChartView } from "./ChartView";

interface Props {
  visual: Visual;
  onCommit: (next: Visual) => void;
  label: string;
  width?: number;
  height?: number;
}

export function ChartEditor({ visual, onCommit, label, width = 640, height = 380 }: Props) {
  const [selection, setSelection] = useState<ElementSelection | null>(null); // r6
  const [drag, setDrag] = useState<DragInstruction | null>(null); // r7
  const gesture = useRef<{ mode: "move" | "resize"; x: number; y: number; base: DragInstruction } | null>(null);

  useEffect(() => {
    setSelection(null);
    setDrag(null);
  }, [visual.id, visual.version]);

  useEffect(() => {
    const move = (e: globalThis.PointerEvent) => {
      const g = gesture.current;
      if (!g) return;
      const ddx = e.clientX - g.x, ddy = e.clientY - g.y;
      setDrag(
        g.mode === "move"
          ? { ...g.base, dx: g.base.dx + ddx, dy: g.base.dy + ddy }
          : { ...g.base, dw: g.base.dw + ddx, dh: g.base.dh + ddy },
      );
    };
    const up = () => (gesture.current = null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, []);

  const startGesture = (mode: "move" | "resize", e: PointerEvent<SVGElement>, base: DragInstruction) => {
    e.stopPropagation();
    e.preventDefault();
    gesture.current = { mode, x: e.clientX, y: e.clientY, base };
  };

  const onElementDown = (id: ChartElementId, e: PointerEvent<SVGElement>, layout: { boxes: Record<ChartElementId, { x: number; y: number; w: number; h: number }> }) => {
    if (selection?.element !== id) {
      // a new selection discards an un-applied drag on another element
      setSelection({ element: id, bbox: layout.boxes[id] });
      setDrag(null);
      startGesture("move", e, { dx: 0, dy: 0, dw: 0, dh: 0 });
    } else startGesture("move", e, drag ?? { dx: 0, dy: 0, dw: 0, dh: 0 });
  };

  const apply = () => {
    if (!selection || !drag) return;
    const prev = visual.overrides[selection.element] ?? { dx: 0, dy: 0, dw: 0, dh: 0 };
    onCommit({
      ...visual,
      version: visual.version + 1,
      overrides: {
        ...visual.overrides,
        [selection.element]: { dx: prev.dx + drag.dx, dy: prev.dy + drag.dy, dw: prev.dw + drag.dw, dh: prev.dh + drag.dh },
      },
    });
  };

  const dirty = !!drag && (drag.dx || drag.dy || drag.dw || drag.dh);

  return (
    <div className="editor">
      <ChartView
        visual={visual}
        width={width}
        height={height}
        selected={selection?.element ?? null}
        pending={selection && drag ? { element: selection.element, drag } : undefined}
        onElementDown={onElementDown}
        onHandleDown={(_, e) => startGesture("resize", e, drag ?? { dx: 0, dy: 0, dw: 0, dh: 0 })}
      />
      <div className="editor-bar">
        <span className="muted">
          {label} · v{visual.version} ·{" "}
          {selection
            ? `selected ${selection.element}${dirty ? ` · move (${Math.round(drag!.dx)}, ${Math.round(drag!.dy)}) resize (${Math.round(drag!.dw)}, ${Math.round(drag!.dh)})` : " · drag it, or its corner handle"}`
            : "click the title, plot or legend to select it"}
        </span>
        <span className="spacer" />
        <button disabled={!dirty} onClick={() => setDrag(null)}>
          Discard
        </button>
        <button className="primary" disabled={!dirty} onClick={apply}>
          Apply edit
        </button>
      </div>
    </div>
  );
}
