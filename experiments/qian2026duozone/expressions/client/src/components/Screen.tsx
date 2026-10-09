import { useRef, useState } from "react";
import { APP_BY_ID } from "../../../shared/catalog";
import type { AppDecisions, OverlapWarning, Rect, WindowRect, Zone } from "../../../shared/types";

type Drag =
  | { kind: "window-move" | "window-resize"; id: string; start: Rect; px: number; py: number }
  | { kind: "zone-move" | "zone-resize"; id: string; start: Rect; px: number; py: number }
  | { kind: "draw"; px: number; py: number };

export interface ScreenProps {
  windows: WindowRect[];
  onWindowsChange?: (w: WindowRect[]) => void;
  /** When set, dropping a dragged window emits a spatial_edit instead of free placement. */
  onWindowDrop?: (windowId: string, x: number, y: number) => void;
  onWindowFocus?: (id: string) => void;
  onWindowClose?: (id: string) => void;
  zones?: Zone[];
  zoneStyle?: "recommendation" | "arrangement";
  onZonesChange?: (z: Zone[]) => void;
  occlusions?: Zone[];
  onOcclusionsChange?: (z: Zone[]) => void;
  drawOcclusions?: boolean;
  warning?: OverlapWarning | null;
  decisions?: AppDecisions;
  onDecide?: (appId: string, d: "accept" | "reject") => void;
  zoneLabels?: Record<string, string>;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const pctStyle = (r: Rect) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

/** The simulated screen: renders windows, zones, occlusion zones and overlap warnings,
 *  and is the surface for every spatial human step (specify zones, modify windows, spatial_edit). */
export function Screen(p: ScreenProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);

  const norm = (e: React.PointerEvent | PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - b.left) / b.width, 0, 1), y: clamp((e.clientY - b.top) / b.height, 0, 1) };
  };

  const begin = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation();
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    setDrag(d);
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const { x, y } = norm(e);
    const dx = x - drag.px, dy = y - drag.py;
    if (drag.kind === "draw") {
      setDraft({ x: Math.min(x, drag.px), y: Math.min(y, drag.py), w: Math.abs(dx), h: Math.abs(dy) });
      return;
    }
    const s = drag.start;
    const next =
      drag.kind.endsWith("move")
        ? { x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h), w: s.w, h: s.h }
        : { x: s.x, y: s.y, w: clamp(s.w + dx, 0.05, 1 - s.x), h: clamp(s.h + dy, 0.05, 1 - s.y) };
    if (drag.kind.startsWith("window")) {
      if (p.onWindowDrop && drag.kind === "window-move") setHoverPoint({ x, y });
      p.onWindowsChange?.(p.windows.map((w) => (w.id === drag.id ? { ...w, ...next } : w)));
    } else {
      const list = drag.id.startsWith("occ") ? p.occlusions! : p.zones!;
      const change = drag.id.startsWith("occ") ? p.onOcclusionsChange : p.onZonesChange;
      change?.(list.map((z) => (z.id === drag.id ? { ...z, ...next } : z)));
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!drag) return;
    const { x, y } = norm(e);
    if (drag.kind === "draw" && draft && draft.w > 0.02 && draft.h > 0.02) {
      p.onOcclusionsChange?.([...(p.occlusions ?? []), { id: `occ-${Date.now()}`, ...draft }]);
    }
    if (drag.kind === "window-move" && p.onWindowDrop) p.onWindowDrop(drag.id, x, y);
    setDrag(null);
    setDraft(null);
    setHoverPoint(null);
  };

  const hoverZone =
    hoverPoint && p.zones
      ? [...p.zones].reverse().find((z) => hoverPoint.x >= z.x && hoverPoint.x <= z.x + z.w && hoverPoint.y >= z.y && hoverPoint.y <= z.y + z.h)
      : undefined;

  const zonesEditable = !!p.onZonesChange;

  return (
    <div
      ref={ref}
      className={`screen ${p.drawOcclusions ? "drawing" : ""}`}
      onPointerDown={(e) => {
        if (p.drawOcclusions) {
          const { x, y } = norm(e);
          begin(e, { kind: "draw", px: x, py: y });
        }
      }}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      <div className="wallpaper" />

      {p.zones?.map((z, i) => (
        <div
          key={z.id}
          className={`zone zone-${p.zoneStyle ?? "arrangement"} ${hoverZone?.id === z.id ? "hover" : ""} ${zonesEditable ? "editable" : ""}`}
          style={pctStyle(z)}
          onPointerDown={zonesEditable ? (e) => begin(e, { kind: "zone-move", id: z.id, start: z, px: norm(e).x, py: norm(e).y }) : undefined}
        >
          <span className="zone-label">{p.zoneLabels?.[z.id] ?? `Zone ${i + 1}`}</span>
          {zonesEditable && (
            <>
              <button className="zone-del" title="Remove zone" onPointerDown={(e) => e.stopPropagation()} onClick={() => p.onZonesChange!(p.zones!.filter((q) => q.id !== z.id))}>×</button>
              <div className="handle" onPointerDown={(e) => begin(e, { kind: "zone-resize", id: z.id, start: z, px: norm(e).x, py: norm(e).y })} />
            </>
          )}
        </div>
      ))}

      {p.windows.map((w) => {
        const app = APP_BY_ID[w.appId];
        const decision = p.decisions?.[w.appId];
        return (
          <div
            key={w.id}
            className={`window ${w.status} ${decision ?? ""}`}
            style={{ ...pctStyle(w), zIndex: 10 + w.z, ["--app" as string]: app?.color }}
            onPointerDown={() => p.onWindowFocus?.(w.id)}
          >
            <div
              className="titlebar"
              onPointerDown={(e) => {
                p.onWindowFocus?.(w.id);
                if (p.onWindowsChange) begin(e, { kind: "window-move", id: w.id, start: w, px: norm(e).x, py: norm(e).y });
              }}
            >
              <span className="dot" />
              <span className="title">{app?.name ?? w.appId}</span>
              {p.onWindowClose && (
                <button className="close" onPointerDown={(e) => e.stopPropagation()} onClick={() => p.onWindowClose!(w.id)}>×</button>
              )}
            </div>
            <div className="content">
              <div className="mock-line" style={{ width: "70%" }} />
              <div className="mock-line" style={{ width: "90%" }} />
              <div className="mock-line" style={{ width: "50%" }} />
              {p.onDecide && (
                <div className="decide" onPointerDown={(e) => e.stopPropagation()}>
                  <button className={decision === "accept" ? "on accept" : ""} onClick={() => p.onDecide!(w.appId, "accept")}>✓ Keep</button>
                  <button className={decision === "reject" ? "on reject" : ""} onClick={() => p.onDecide!(w.appId, "reject")}>✕ Drop</button>
                </div>
              )}
            </div>
            {p.onWindowsChange && !p.onWindowDrop && (
              <div className="handle" onPointerDown={(e) => begin(e, { kind: "window-resize", id: w.id, start: w, px: norm(e).x, py: norm(e).y })} />
            )}
          </div>
        );
      })}

      {p.occlusions?.map((o) => (
        <div
          key={o.id}
          className="occlusion"
          style={pctStyle(o)}
          onPointerDown={p.onOcclusionsChange ? (e) => begin(e, { kind: "zone-move", id: o.id, start: o, px: norm(e).x, py: norm(e).y }) : undefined}
        >
          <span>keep clear</span>
          {p.onOcclusionsChange && (
            <>
              <button className="zone-del" onPointerDown={(e) => e.stopPropagation()} onClick={() => p.onOcclusionsChange!(p.occlusions!.filter((q) => q.id !== o.id))}>×</button>
              <div className="handle" onPointerDown={(e) => begin(e, { kind: "zone-resize", id: o.id, start: o, px: norm(e).x, py: norm(e).y })} />
            </>
          )}
        </div>
      ))}

      {p.warning?.regions.map((r, i) => <div key={i} className="overlap" style={pctStyle(r)} />)}
      {draft && <div className="occlusion draft" style={pctStyle(draft)} />}
    </div>
  );
}
