// tool_2 — interactive tree visualization of the thinking_map.
import { useMemo, useRef, useState } from "react";
import { hierarchy, tree } from "d3-hierarchy";
import type { MapNode, ThinkingMap } from "../../../shared/types";
import { imgUrl } from "../api";

interface Props {
  map: ThinkingMap;
  selectedId: string | null;
  checked: Set<string>;
  onSelect: (n: MapNode) => void;
  onToggle: (n: MapNode) => void;
}

type TNode = MapNode & { children?: TNode[] };

const SIZE: Record<MapNode["type"], { w: number; h: number }> = {
  word: { w: 120, h: 30 },
  image: { w: 96, h: 58 },
  feature: { w: 150, h: 26 },
  group: { w: 150, h: 30 },
};

export default function ThinkingMapView({ map, selectedId, checked, onSelect, onToggle }: Props) {
  const [view, setView] = useState({ x: 40, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  const layout = useMemo(() => {
    const byParent = new Map<string | null, MapNode[]>();
    for (const n of map.nodes) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
    const build = (n: MapNode): TNode => ({ ...n, children: (byParent.get(n.id) ?? []).map(build) });
    const root: TNode = { id: "__root", parentId: null, type: "group", label: "", children: (byParent.get(null) ?? []).map(build) };
    const h = hierarchy<TNode>(root, (d) => d.children);
    tree<TNode>().nodeSize([70, 200]).separation((a, b) => (a.parent === b.parent ? 1 : 1.3))(h);
    const nodes = h.descendants().filter((d) => d.data.id !== "__root");
    const links = h.links().filter((l) => l.source.data.id !== "__root");
    const ys = nodes.map((n) => n.x ?? 0);
    return { nodes, links, minY: Math.min(0, ...ys), maxY: Math.max(0, ...ys) };
  }, [map]);

  if (!map.nodes.length)
    return (
      <div className="map-empty">
        <p>The thinking map is empty.</p>
        <p className="muted">Enter a Kansei word on the right to start.</p>
      </div>
    );

  const offsetY = -layout.minY + 40;

  return (
    <svg
      className="map"
      onWheel={(e) => {
        const k = Math.min(2.5, Math.max(0.3, view.k * (e.deltaY < 0 ? 1.1 : 0.9)));
        setView({ ...view, k });
      }}
      onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y })}
      onMouseMove={(e) => drag.current && setView({ ...view, x: drag.current.vx + e.clientX - drag.current.x, y: drag.current.vy + e.clientY - drag.current.y })}
      onMouseUp={() => (drag.current = null)}
      onMouseLeave={() => (drag.current = null)}
    >
      <g transform={`translate(${view.x} ${view.y + offsetY * view.k}) scale(${view.k})`}>
        {layout.links.map((l) => {
          const sx = (l.source.y ?? 0) + SIZE[l.source.data.type].w / 2,
            sy = l.source.x ?? 0,
            tx = (l.target.y ?? 0) - SIZE[l.target.data.type].w / 2,
            ty = l.target.x ?? 0;
          const mx = (sx + tx) / 2;
          return <path key={l.target.data.id} className="link" d={`M${sx},${sy} C${mx},${sy} ${mx},${ty} ${tx},${ty}`} />;
        })}
        {layout.nodes.map((d) => {
          const n = d.data;
          const { w, h } = SIZE[n.type];
          const x = (d.y ?? 0) - w / 2,
            y = (d.x ?? 0) - h / 2;
          const sel = n.id === selectedId;
          const chk = checked.has(n.id);
          const cls = `node ${n.type} ${n.role ?? ""} ${sel ? "selected" : ""} ${chk ? "checked" : ""}`;
          return (
            <g
              key={n.id}
              className={cls}
              transform={`translate(${x} ${y})`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => (e.shiftKey || n.type !== "word" ? onToggle(n) : onSelect(n))}
              onDoubleClick={() => onSelect(n)}
            >
              <title>
                {n.type === "feature" && n.feature
                  ? `${n.feature.component}\nshape: ${n.feature.shape}\ncolor: ${n.feature.color}\ntexture: ${n.feature.texture}`
                  : n.rationale ?? n.label}
              </title>
              {n.type === "image" && n.imageId ? (
                <>
                  <rect width={w} height={h} rx={6} className="frame" />
                  <image href={imgUrl(n.imageId)} x={3} y={3} width={w - 6} height={h - 16} preserveAspectRatio="xMidYMid meet" />
                  <text x={w / 2} y={h - 4} textAnchor="middle" className="cap">
                    {n.label.length > 16 ? n.label.slice(0, 15) + "…" : n.label}
                  </text>
                  {chk && <circle cx={w - 6} cy={6} r={6} className="tick" />}
                </>
              ) : (
                <>
                  <rect width={w} height={h} rx={n.type === "word" ? h / 2 : 5} className="frame" />
                  <text x={w / 2} y={h / 2 + 4} textAnchor="middle">
                    {n.label.length > 20 ? n.label.slice(0, 19) + "…" : n.label}
                  </text>
                  {chk && <circle cx={w - 6} cy={6} r={5} className="tick" />}
                </>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
