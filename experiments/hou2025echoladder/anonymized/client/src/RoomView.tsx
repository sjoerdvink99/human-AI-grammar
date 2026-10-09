import { useEffect, useRef, useState } from "react";
import { ASSET_BY_ID } from "../../shared/assets";
import { extents } from "../../shared/scene";
import { objectSvg, roomBackgroundSvg } from "../../shared/svg";
import type { Scene, SceneObject } from "../../shared/types";

/**
 * The main view of r4 (artifact spatial).
 * Process 7: [human select] an object (r18) → [human modify] drag / rotate / delete → r4_3.
 * Process 4: when `preview` is set, shows the previewed scene (tool execute, nothing committed).
 */
export function RoomView(props: {
  scene: Scene;
  preview?: { scene: Scene; title: string; removed: SceneObject[] };
  labels: Record<string, { name: string }>;
  onEdit: (e: { id: string; x?: number; y?: number; rotation?: number; remove?: boolean }) => void;
  onClosePreview: () => void;
}) {
  const { scene, preview } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [selected, setSelected] = useState<string | null>(null); // r18
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null);

  const shown = preview ? preview.scene : scene;
  const sel = !preview && selected ? scene.objects.find((o) => o.id === selected) : undefined;

  useEffect(() => {
    if (selected && !scene.objects.some((o) => o.id === selected)) setSelected(null);
  }, [scene, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sel || (e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "Delete" || e.key === "Backspace") props.onEdit({ id: sel.id, remove: true });
      if (e.key === "r" || e.key === "R") props.onEdit({ id: sel.id, rotation: sel.rotation + (e.shiftKey ? -90 : 90) });
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, props]);

  const toRoom = (e: React.PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };

  const m = 30;
  const sorted = [...shown.objects].sort((a, b) => {
    const h = (o: SceneObject) => (o.placeholder ? (o.placeholder.category === "rugs" ? 0 : 50) : ASSET_BY_ID[o.assetId]?.category === "rugs" ? 0 : ASSET_BY_ID[o.assetId]?.h ?? 50);
    return h(a) - h(b);
  });

  return (
    <div className="room">
      {preview && (
        <div className="preview-banner">
          Previewing <b>{preview.title}</b>. The room has not changed.
          <button onClick={props.onClosePreview}>Close preview</button>
        </div>
      )}
      <svg
        ref={svgRef}
        viewBox={`${-m} ${-m} ${scene.width + 2 * m} ${scene.depth + 2 * m}`}
        onPointerMove={(e) => {
          if (!drag) return;
          const p = toRoom(e);
          setDrag({ ...drag, x: p.x - drag.dx, y: p.y - drag.dy });
        }}
        onPointerUp={() => {
          if (drag) {
            const o = scene.objects.find((x) => x.id === drag.id);
            if (o && (Math.abs(o.x - drag.x) > 1 || Math.abs(o.y - drag.y) > 1)) props.onEdit({ id: drag.id, x: Math.round(drag.x), y: Math.round(drag.y) });
          }
          setDrag(null);
        }}
        onPointerDown={(e) => {
          if (e.target === svgRef.current || (e.target as Element).getAttribute("data-bg")) setSelected(null);
        }}
      >
        <g data-bg="1" dangerouslySetInnerHTML={{ __html: roomBackgroundSvg(scene) }} />
        {preview?.removed.map((o) => {
          const { hw, hd } = extents(o);
          return (
            <g key={`rm-${o.id}`}>
              <rect x={o.x - hw} y={o.y - hd} width={hw * 2} height={hd * 2} fill="#ffdede" fillOpacity={0.5} stroke="#d33" strokeDasharray="5 4" />
              <text x={o.x} y={o.y} textAnchor="middle" fontSize={11} fill="#b00">removed {o.id}</text>
            </g>
          );
        })}
        {sorted.map((o) => {
          const live = drag && drag.id === o.id ? { ...o, x: drag.x, y: drag.y } : o;
          const name = props.labels[o.assetId]?.name;
          return (
            <g
              key={o.id}
              className={preview ? "obj" : "obj editable"}
              onPointerDown={(e) => {
                if (preview) return;
                e.stopPropagation();
                (e.target as Element).setPointerCapture?.(e.pointerId);
                setSelected(o.id);
                const p = toRoom(e);
                setDrag({ id: o.id, dx: p.x - o.x, dy: p.y - o.y, x: o.x, y: o.y });
              }}
            >
              <title>{`${o.id}${name ? ` — ${name}` : ""}`}</title>
              <g dangerouslySetInnerHTML={{ __html: objectSvg(live, { ghost: o.fromProposal }) }} />
            </g>
          );
        })}
        {sel && (() => {
          const live = drag && drag.id === sel.id ? { ...sel, x: drag.x, y: drag.y } : sel;
          const { hw, hd } = extents(live);
          return <rect x={live.x - hw - 4} y={live.y - hd - 4} width={hw * 2 + 8} height={hd * 2 + 8} fill="none" stroke="#1b7fd1" strokeWidth={2} pointerEvents="none" />;
        })()}
      </svg>
      {sel && (
        <div className="obj-toolbar">
          <span>
            <b>{sel.id}</b> {props.labels[sel.assetId]?.name ?? sel.assetId} · ({Math.round(sel.x)}, {Math.round(sel.y)}) · {sel.rotation}°
          </span>
          <button onClick={() => props.onEdit({ id: sel.id, rotation: sel.rotation - 90 })}>⟲ Rotate</button>
          <button onClick={() => props.onEdit({ id: sel.id, rotation: sel.rotation + 90 })}>⟳ Rotate</button>
          <button className="danger" onClick={() => props.onEdit({ id: sel.id, remove: true })}>Delete</button>
        </div>
      )}
      {!sel && !preview && <div className="hint">Drag furniture to move it. Click to select, then rotate (R) or delete (Del).</div>}
    </div>
  );
}
