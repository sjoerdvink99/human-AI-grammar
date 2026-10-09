// patch_view_1 / scored_view_1: [tool_2 compose] — patch thumbnails on the t-SNE grid layout,
// with overlays. Human [select] happens directly on the view: click toggles a patch,
// drag draws a rectangle that adds every visible patch inside it (Alt-drag removes).
import { useMemo, useRef, useState } from "react";
import { fileUrl } from "../api";
import type { ImageItem, Layout, Overlay, Patch } from "../types";

const CLASS_COLORS = ["#e8590c", "#1971c2", "#2f9e44", "#9c36b5", "#f08c00", "#0c8599", "#c2255c", "#5c940d"];

export function scoreColor(s: number) {
  // sequential: pale yellow → deep purple
  const t = Math.max(0, Math.min(1, s));
  const r = Math.round(255 - t * 170), g = Math.round(237 - t * 200), b = Math.round(160 - t * 20);
  return `rgb(${r},${g},${b})`;
}

interface Props {
  patches: Patch[];
  images: ImageItem[];
  layout: Layout;
  grid: { cols: number; rows: number };
  classes: string[];
  visible: Set<string>; // filtered_patches
  selected: Set<string>; // selected_examples
  onSelect: (next: Set<string>) => void;
  overlay: Overlay;
  scores?: Record<string, number>;
  highlight?: Set<string>; // candidate_patches
  labeled?: Map<string, "positive" | "negative">;
}

export default function PatchView(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number; remove: boolean } | null>(null);
  const [hover, setHover] = useState<{ patch: Patch; x: number; y: number } | null>(null);
  const imgById = useMemo(() => new Map(p.images.map((i) => [i.id, i])), [p.images]);
  const cell = Math.max(18, Math.min(40, Math.floor(820 / Math.max(1, p.grid.cols))));

  const border = (patch: Patch) => {
    const img = imgById.get(patch.imageId);
    if (!img) return "transparent";
    if (p.overlay === "correctness") return img.pred === img.gt ? "#2f9e44" : "#e03131";
    if (p.overlay === "gt") return CLASS_COLORS[p.classes.indexOf(img.gt) % CLASS_COLORS.length];
    if (p.overlay === "pred") return CLASS_COLORS[p.classes.indexOf(img.pred ?? "") % CLASS_COLORS.length];
    if (p.overlay === "concept" && p.scores) return scoreColor(p.scores[patch.id] ?? 0);
    return "transparent";
  };

  const local = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const { x, y } = local(e);
    setDrag({ x0: x, y0: y, x1: x, y1: y, remove: e.altKey });
  };
  const onMove = (e: React.MouseEvent) => {
    if (drag) setDrag({ ...drag, ...(() => { const l = local(e); return { x1: l.x, y1: l.y }; })() });
  };
  const onUp = (e: React.MouseEvent) => {
    if (!drag) return;
    const { x0, y0, x1, y1, remove } = drag;
    setDrag(null);
    const next = new Set(p.selected);
    if (Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4) {
      // click: toggle the patch under the cursor
      const cx = Math.floor(x1 / cell), cy = Math.floor(y1 / cell);
      const hit = p.patches.find((pt) => p.layout[pt.id]?.x === cx && p.layout[pt.id]?.y === cy);
      if (hit && p.visible.has(hit.id)) {
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
        if (!e.shiftKey && !e.metaKey && !e.ctrlKey && !next.has(hit.id)) {
          /* toggled off */
        }
      }
    } else {
      const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
      for (const pt of p.patches) {
        const l = p.layout[pt.id];
        if (!l || !p.visible.has(pt.id)) continue;
        const cx = l.x * cell + cell / 2, cy = l.y * cell + cell / 2;
        if (cx >= ax && cx <= bx && cy >= ay && cy <= by) remove ? next.delete(pt.id) : next.add(pt.id);
      }
    }
    p.onSelect(next);
  };

  const hoverImg = hover ? imgById.get(hover.patch.imageId) : undefined;
  return (
    <div className="patch-view-wrap">
      <div
        ref={ref}
        className="patch-view"
        style={{ width: p.grid.cols * cell, height: p.grid.rows * cell }}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={() => { setDrag(null); setHover(null); }}
      >
        {p.patches.map((pt) => {
          const l = p.layout[pt.id];
          if (!l) return null;
          const vis = p.visible.has(pt.id);
          const sel = p.selected.has(pt.id);
          const lab = p.labeled?.get(pt.id);
          const cand = p.highlight?.has(pt.id);
          const b = border(pt);
          return (
            <div
              key={pt.id}
              className={`patch ${vis ? "" : "dim"} ${sel ? "sel" : ""} ${cand ? "cand" : ""}`}
              style={{ left: l.x * cell, top: l.y * cell, width: cell, height: cell, boxShadow: b !== "transparent" ? `inset 0 0 0 3px ${b}` : undefined }}
              onMouseEnter={(e) => setHover({ patch: pt, x: e.clientX, y: e.clientY })}
            >
              <img src={fileUrl(pt.file)} alt="" draggable={false} />
              {lab && <span className={`badge ${lab}`}>{lab === "positive" ? "+" : "−"}</span>}
            </div>
          );
        })}
        {drag && (
          <div className="lasso" style={{ left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) }} />
        )}
      </div>
      {hover && hoverImg && !drag && (
        <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }}>
          <img src={fileUrl(hoverImg.file)} alt="" />
          <div>
            <div><b>{hoverImg.id}</b> · patch r{hover.patch.row}c{hover.patch.col}</div>
            <div>true: {hoverImg.gt} · predicted: <span className={hoverImg.pred === hoverImg.gt ? "ok" : "bad"}>{hoverImg.pred}</span></div>
            {p.scores && <div>concept score: {(p.scores[hover.patch.id] ?? 0).toFixed(2)}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

export { CLASS_COLORS };
