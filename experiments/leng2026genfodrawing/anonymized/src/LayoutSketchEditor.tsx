// Direct-manipulation editor for r17 layout (human modify) and r18 sketch (human generate).
import { useRef, useState } from "react";
import type { Layout, LayoutBox } from "../shared/schemas.ts";
import type { Stroke } from "./state.ts";

type Mode = "arrange" | "sketch";
const PEN_COLORS = ["#222222", "#ffffff", "#e4572e", "#f3a712", "#29bf12", "#2e86de", "#8e44ad", "#a0522d"];

export function LayoutSketchEditor({ width, height, layout, onLayout, strokes, onStrokes, productUrl, initialMode = "arrange" }: {
  width: number; height: number; layout: Layout; onLayout: (l: Layout) => void;
  strokes: Stroke[]; onStrokes: (s: Stroke[]) => void; productUrl: string; initialMode?: Mode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [pen, setPen] = useState({ color: PEN_COLORS[4], size: 18 });
  const [drag, setDrag] = useState<{ id: string; kind: "move" | "resize"; px: number; py: number; box: LayoutBox } | null>(null);
  const [live, setLive] = useState<Stroke | null>(null);

  const norm = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  function onBoxDown(e: React.PointerEvent, b: LayoutBox, kind: "move" | "resize") {
    if (mode !== "arrange") return;
    e.stopPropagation();
    ref.current!.setPointerCapture(e.pointerId);
    const p = norm(e);
    setDrag({ id: b.id, kind, px: p.x, py: p.y, box: b });
  }

  function onMove(e: React.PointerEvent) {
    const p = norm(e);
    if (drag) {
      const dx = p.x - drag.px, dy = p.y - drag.py, b = drag.box;
      const nb = drag.kind === "move"
        ? { ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) }
        : { ...b, w: clamp(b.w + dx, 0.05, 1 - b.x), h: clamp(b.h + dy, 0.03, 1 - b.y) };
      onLayout({ boxes: layout.boxes.map((x) => (x.id === b.id ? nb : x)) });
    } else if (live) {
      setLive({ ...live, points: [...live.points, p] });
    }
  }

  function onUp() {
    if (live && live.points.length > 1) onStrokes([...strokes, live]);
    setLive(null); setDrag(null);
  }

  const patchBox = (id: string, p: Partial<LayoutBox>) => onLayout({ boxes: layout.boxes.map((x) => (x.id === id ? { ...x, ...p } : x)) });

  return (
    <div className="lse">
      <div className="row toolbar">
        <div className="seg">
          <button className={mode === "arrange" ? "on" : ""} onClick={() => setMode("arrange")}>Arrange layout</button>
          <button className={mode === "sketch" ? "on" : ""} onClick={() => setMode("sketch")}>Sketch background</button>
        </div>
        {mode === "sketch" && (
          <>
            {PEN_COLORS.map((c) => <button key={c} className={`swatch ${pen.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => setPen({ ...pen, color: c })} />)}
            <input type="range" min={3} max={80} value={pen.size} onChange={(e) => setPen({ ...pen, size: Number(e.target.value) })} title="brush size" />
            <button disabled={!strokes.length} onClick={() => onStrokes(strokes.slice(0, -1))}>Undo</button>
            <button disabled={!strokes.length} onClick={() => onStrokes([])}>Clear</button>
          </>
        )}
      </div>
      <div
        ref={ref}
        className={`lse-canvas mode-${mode}`}
        style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, ${(560 * width) / height}px)` }}
        onPointerDown={(e) => {
          if (mode !== "sketch") return;
          ref.current!.setPointerCapture(e.pointerId);
          setLive({ ...pen, points: [norm(e)] });
        }}
        onPointerMove={onMove}
        onPointerUp={onUp}
      >
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="strokes">
          {[...strokes, ...(live ? [live] : [])].map((s, i) => (
            <polyline key={i} points={s.points.map((p) => `${p.x * width},${p.y * height}`).join(" ")}
              stroke={s.color} strokeWidth={s.size} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
          ))}
        </svg>
        {layout.boxes.map((b) => (
          <div key={b.id} className={`lbox role-${b.role}`}
            style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, color: b.color, textAlign: b.align }}
            onPointerDown={(e) => onBoxDown(e, b, "move")}>
            {b.role === "product" ? <img src={productUrl} alt="" draggable={false} /> : <span>{b.text}</span>}
            <i className="handle" onPointerDown={(e) => onBoxDown(e, b, "resize")} />
          </div>
        ))}
      </div>
      {mode === "arrange" && (
        <table className="boxtable small">
          <thead><tr><th>box</th><th>align</th><th>text colour</th></tr></thead>
          <tbody>
            {layout.boxes.map((b) => (
              <tr key={b.id}>
                <td>{b.id}</td>
                <td>{b.role !== "product" && (["left", "center", "right"] as const).map((a) => (
                  <button key={a} className={b.align === a ? "on" : ""} onClick={() => patchBox(b.id, { align: a })}>{a[0].toUpperCase()}</button>
                ))}</td>
                <td>{b.role !== "product" && <input type="color" value={b.color} onChange={(e) => patchBox(b.id, { color: e.target.value })} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function clamp(v: number, lo: number, hi: number) { return Math.min(hi, Math.max(lo, v)); }

/** Renders r18 (sketch over grey layout placeholders) to a PNG the models can look at. */
export function renderSketch(layout: Layout, strokes: Stroke[], width: number, height: number): string {
  const scale = 512 / Math.max(width, height);
  const W = Math.round(width * scale), H = Math.round(height * scale);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  for (const s of strokes) {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.size * scale; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.globalAlpha = 0.85;
    ctx.beginPath();
    s.points.forEach((p, i) => (i ? ctx.lineTo(p.x * W, p.y * H) : ctx.moveTo(p.x * W, p.y * H)));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([6, 4]);
  for (const b of layout.boxes) {
    ctx.fillStyle = "rgba(200,200,200,0.45)"; ctx.strokeStyle = "#888";
    ctx.fillRect(b.x * W, b.y * H, b.w * W, b.h * H);
    ctx.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
    ctx.fillStyle = "#555"; ctx.font = "12px sans-serif"; ctx.fillText(b.role.toUpperCase(), b.x * W + 4, b.y * H + 14);
  }
  return c.toDataURL("image/png");
}
