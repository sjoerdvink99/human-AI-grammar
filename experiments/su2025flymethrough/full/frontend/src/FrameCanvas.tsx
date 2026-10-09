// A frame with mask polygons and clicks drawn on top. Clicking places annotation_points:
// left click = positive, shift+click or right click = negative, click on a point = remove it.
import { MouseEvent, useRef } from "react";
import { Point, Poly } from "./api";

export type Overlay = { poly: Poly; color: string; dashed?: boolean; label?: string; strong?: boolean };

type Props = {
  src: string;
  overlays?: Overlay[];
  points?: Point[];
  onPointsChange?: (pts: Point[]) => void;
  disabled?: boolean;
  aspect?: number; // width / height
};

export default function FrameCanvas({ src, overlays = [], points = [], onPointsChange, disabled, aspect = 16 / 9 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const interactive = !!onPointsChange && !disabled;

  const place = (e: MouseEvent, negative: boolean) => {
    if (!interactive) return;
    e.preventDefault();
    const r = ref.current!.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const hitR = 12 / r.width;
    const near = points.findIndex((p) => Math.hypot((p.x - x) * 1, (p.y - y) * (r.height / r.width)) < hitR);
    if (near >= 0) {
      onPointsChange!(points.filter((_, i) => i !== near));
      return;
    }
    onPointsChange!([...points, { x: clamp(x), y: clamp(y), positive: !negative }]);
  };

  return (
    <div
      ref={ref}
      className={`framecanvas ${interactive ? "interactive" : ""}`}
      style={{ aspectRatio: String(aspect) }}
      onClick={(e) => place(e, e.shiftKey)}
      onContextMenu={(e) => place(e, true)}
    >
      <img src={src} draggable={false} alt="" />
      <svg viewBox={`0 0 ${aspect * 1000} 1000`} preserveAspectRatio="none">
        {overlays.map((o, i) => (
          <g key={i}>
            <polygon
              points={o.poly.map(([x, y]) => `${x * aspect * 1000},${y * 1000}`).join(" ")}
              fill={o.dashed ? "none" : o.color}
              fillOpacity={o.strong ? 0.4 : 0.25}
              stroke={o.color}
              strokeWidth={o.strong ? 6 : 4}
              strokeDasharray={o.dashed ? "14 10" : undefined}
            />
            {o.label && o.poly.length > 0 && (
              <text x={o.poly[0][0] * aspect * 1000} y={Math.max(30, o.poly[0][1] * 1000 - 10)}
                fill="#fff" stroke="#000" strokeWidth={4} paintOrder="stroke" fontSize={34} fontWeight={700}>
                {o.label}
              </text>
            )}
          </g>
        ))}
        {points.map((p, i) => (
          <g key={`p${i}`} transform={`translate(${p.x * aspect * 1000},${p.y * 1000})`}>
            <circle r={14} fill={p.positive ? "#1fd65f" : "#f03030"} stroke="#000" strokeWidth={4} />
            <text textAnchor="middle" dy={9} fontSize={26} fontWeight={900} fill="#000">{p.positive ? "+" : "−"}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
