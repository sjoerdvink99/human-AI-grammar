// Top-down SVG view of a room — the rendering half of tool_1. Used by both modes.
import { useRef, useState } from "react";
import { extent, openingClearance } from "../../shared/geometry";
import type { Conflict, Opening, PlacedItem, Zone } from "../../shared/types";

interface Props {
  room: { width: number; depth: number };
  openings: Opening[];
  items: PlacedItem[];
  selectedIds?: string[];
  zones?: Zone[];
  conflicts?: Conflict[]; // r22 overlay
  ghostItems?: PlacedItem[]; // earlier version shown for comparison
  mode?: "select" | "place" | "zone";
  onSelect?: (ids: string[]) => void;
  onDragEnd?: (ids: string[], dx: number, dy: number) => void;
  onBackgroundClick?: (pt: { x: number; y: number }) => void;
  onZoneDrawn?: (zone: Omit<Zone, "id">) => void;
  height?: number;
}

const M = 40; // margin in cm around the room

export function FloorPlan(p: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ ids: string[]; start: { x: number; y: number }; dx: number; dy: number } | null>(null);
  const [draft, setDraft] = useState<{ start: { x: number; y: number }; end: { x: number; y: number } } | null>(null);
  const selected = p.selectedIds ?? [];

  const toRoom = (e: React.PointerEvent) => {
    const s = svg.current!;
    const pt = s.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const r = pt.matrixTransform(s.getScreenCTM()!.inverse());
    return { x: r.x, y: r.y };
  };

  const onItemDown = (e: React.PointerEvent, id: string) => {
    if (p.mode === "zone") return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    let ids: string[];
    if (e.shiftKey) ids = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
    else ids = selected.includes(id) ? selected : [id];
    p.onSelect?.(ids);
    if (ids.includes(id)) setDrag({ ids, start: toRoom(e), dx: 0, dy: 0 });
  };

  const onMove = (e: React.PointerEvent) => {
    if (drag) {
      const pt = toRoom(e);
      setDrag({ ...drag, dx: pt.x - drag.start.x, dy: pt.y - drag.start.y });
    } else if (draft) setDraft({ ...draft, end: toRoom(e) });
  };

  const onUp = () => {
    if (drag && (Math.abs(drag.dx) > 2 || Math.abs(drag.dy) > 2)) p.onDragEnd?.(drag.ids, drag.dx, drag.dy);
    setDrag(null);
    if (draft) {
      const x = Math.max(0, Math.min(draft.start.x, draft.end.x));
      const y = Math.max(0, Math.min(draft.start.y, draft.end.y));
      const w = Math.min(p.room.width, Math.max(draft.start.x, draft.end.x)) - x;
      const h = Math.min(p.room.depth, Math.max(draft.start.y, draft.end.y)) - y;
      if (w > 10 && h > 10) p.onZoneDrawn?.({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) });
      setDraft(null);
    }
  };

  const onBgDown = (e: React.PointerEvent) => {
    const pt = toRoom(e);
    if (p.mode === "zone") {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      setDraft({ start: pt, end: pt });
      return;
    }
    if (pt.x >= 0 && pt.y >= 0 && pt.x <= p.room.width && pt.y <= p.room.depth) p.onBackgroundClick?.(pt);
    p.onSelect?.([]);
  };

  const { width: W, depth: D } = p.room;

  return (
    <svg
      ref={svg}
      className={`floorplan mode-${p.mode ?? "select"}`}
      viewBox={`${-M} ${-M} ${W + 2 * M} ${D + 2 * M}`}
      style={{ height: p.height ?? 560 }}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerDown={onBgDown}
    >
      <defs>
        <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse">
          <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#e7e2da" strokeWidth="1" />
        </pattern>
        <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="#d64545" strokeWidth="3" />
        </pattern>
        <pattern id="zonehatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <line x1="0" y1="0" x2="0" y2="10" stroke="#3b82f6" strokeWidth="2" opacity="0.5" />
        </pattern>
      </defs>
      <rect x={0} y={0} width={W} height={D} fill="#fbf8f3" />
      <rect x={0} y={0} width={W} height={D} fill="url(#grid)" />
      <rect x={0} y={0} width={W} height={D} fill="none" stroke="#3b3633" strokeWidth={8} />
      <text x={W / 2} y={-18} className="dim">{W} cm</text>
      <text x={-14} y={D / 2} className="dim" transform={`rotate(-90 ${-14} ${D / 2})`}>{D} cm</text>

      {p.openings.map((o) => (
        <OpeningShape key={o.id} o={o} room={p.room} />
      ))}

      {(p.zones ?? []).map((z) => (
        <g key={z.id}>
          <rect x={z.x} y={z.y} width={z.width} height={z.height} fill="url(#zonehatch)" stroke="#3b82f6" strokeDasharray="8 6" strokeWidth={2} />
          <text x={z.x + 6} y={z.y + 18} className="zone-label">{z.id}</text>
        </g>
      ))}

      {(p.ghostItems ?? []).map((it) => (
        <ItemShape key={"ghost-" + it.id} item={it} ghost />
      ))}

      {[...p.items]
        .sort((a, b) => (a.category === "rug" ? -1 : 0) - (b.category === "rug" ? -1 : 0))
        .map((it) => {
          const moving = drag?.ids.includes(it.id);
          const shown = moving ? { ...it, x: it.x + drag!.dx, y: it.y + drag!.dy } : it;
          return (
            <g key={it.id} onPointerDown={(e) => onItemDown(e, it.id)} style={{ cursor: p.mode === "zone" ? "crosshair" : "grab" }}>
              <ItemShape item={shown} selected={selected.includes(it.id)} />
            </g>
          );
        })}

      {(p.conflicts ?? []).map((c, i) => (
        <rect key={i} x={c.area.x} y={c.area.y} width={c.area.width} height={c.area.height} fill="url(#hatch)" stroke="#d64545" strokeWidth={2} opacity={0.85} pointerEvents="none" />
      ))}

      {draft && (
        <rect
          x={Math.min(draft.start.x, draft.end.x)}
          y={Math.min(draft.start.y, draft.end.y)}
          width={Math.abs(draft.end.x - draft.start.x)}
          height={Math.abs(draft.end.y - draft.start.y)}
          fill="rgba(59,130,246,0.15)"
          stroke="#3b82f6"
          strokeDasharray="6 4"
          strokeWidth={2}
        />
      )}
    </svg>
  );
}

function OpeningShape({ o, room }: { o: Opening; room: { width: number; depth: number } }) {
  const horizontal = o.wall === "north" || o.wall === "south";
  const wx = horizontal ? o.offset : o.wall === "west" ? 0 : room.width;
  const wy = horizontal ? (o.wall === "north" ? 0 : room.depth) : o.offset;
  const gap = horizontal
    ? { x1: wx, y1: wy, x2: wx + o.width, y2: wy }
    : { x1: wx, y1: wy, x2: wx, y2: wy + o.width };
  if (o.kind === "window") {
    return (
      <g pointerEvents="none">
        <line {...gap} stroke="#fbf8f3" strokeWidth={9} />
        <line {...gap} stroke="#5aa9e6" strokeWidth={4} />
        <text x={(gap.x1 + gap.x2) / 2} y={(gap.y1 + gap.y2) / 2 + (o.wall === "north" ? 18 : o.wall === "south" ? -14 : 0)} className="opening-label">{o.id}</text>
      </g>
    );
  }
  const c = openingClearance(o, room);
  // Hinge at the wall start; leaf swings into the room.
  const r = o.width;
  let arc = "";
  if (o.wall === "north") arc = `M ${wx} ${wy + r} A ${r} ${r} 0 0 0 ${wx + r} ${wy}`;
  if (o.wall === "south") arc = `M ${wx} ${wy - r} A ${r} ${r} 0 0 1 ${wx + r} ${wy}`;
  if (o.wall === "west") arc = `M ${wx + r} ${wy} A ${r} ${r} 0 0 1 ${wx} ${wy + r}`;
  if (o.wall === "east") arc = `M ${wx - r} ${wy} A ${r} ${r} 0 0 0 ${wx} ${wy + r}`;
  const leaf =
    o.wall === "north" ? { x2: wx, y2: wy + r } : o.wall === "south" ? { x2: wx, y2: wy - r } : o.wall === "west" ? { x2: wx + r, y2: wy } : { x2: wx - r, y2: wy };
  return (
    <g pointerEvents="none">
      <rect x={c.x} y={c.y} width={c.width} height={c.height} fill="rgba(120,110,100,0.06)" />
      <line {...gap} stroke="#fbf8f3" strokeWidth={9} />
      <line x1={wx} y1={wy} {...leaf} stroke="#3b3633" strokeWidth={3} />
      <path d={arc} fill="none" stroke="#8a817a" strokeDasharray="5 4" strokeWidth={1.5} />
      <text x={c.x + c.width / 2} y={c.y + c.height / 2} className="opening-label">{o.id}</text>
    </g>
  );
}

function ItemShape({ item, selected, ghost }: { item: PlacedItem; selected?: boolean; ghost?: boolean }) {
  const { w, h } = extent(item);
  const x = item.x - w / 2;
  const y = item.y - h / 2;
  // Front edge marker: at rotation 0 the front faces south.
  const front = {
    0: { x1: x + 6, y1: y + h - 5, x2: x + w - 6, y2: y + h - 5 },
    90: { x1: x + 5, y1: y + 6, x2: x + 5, y2: y + h - 6 },
    180: { x1: x + 6, y1: y + 5, x2: x + w - 6, y2: y + 5 },
    270: { x1: x + w - 5, y1: y + 6, x2: x + w - 5, y2: y + h - 6 },
  }[item.rotation];
  const style = ghost
    ? { fill: "none", stroke: "#9a938c", strokeDasharray: "6 5", strokeWidth: 2 }
    : { fill: item.color, fillOpacity: item.category === "rug" ? 0.45 : 0.9, stroke: selected ? "#1d4ed8" : "#3b3633", strokeWidth: selected ? 5 : 1.5 };
  return (
    <g pointerEvents={ghost ? "none" : undefined}>
      {item.shape === "round" ? (
        <ellipse cx={item.x} cy={item.y} rx={w / 2} ry={h / 2} {...style} />
      ) : (
        <rect x={x} y={y} width={w} height={h} rx={4} {...style} />
      )}
      {!ghost && item.category !== "rug" && item.shape === "rect" && <line {...front} stroke="rgba(0,0,0,0.45)" strokeWidth={3} />}
      {!ghost && (
        <text x={item.x} y={item.y} className="item-label" style={{ fontSize: Math.max(11, Math.min(18, w / 7)) }}>
          {item.name}
        </text>
      )}
    </g>
  );
}
