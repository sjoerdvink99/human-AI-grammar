import { useRef } from "react";
import type { Region } from "../../shared/types.ts";

interface Props {
  width: number;
  height: number;
  /** committed region (r2_1) */
  region: Region | null;
  /** draft region being modified (r2_2); when set, it is the one edited */
  draft?: Region | null;
  editable: boolean;
  onChange?: (r: Region) => void;
  highlight?: number[] | null;
}

type Drag =
  | { kind: "new"; x0: number; y0: number }
  | { kind: "move"; dx: number; dy: number }
  | { kind: "corner"; ax: number; ay: number };

const MIN = 6;

/** Direct manipulation of the selection (r2) on the image: draw, move, resize. */
export function RegionEditor({ width, height, region, draft, editable, onChange, highlight }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const active = draft ?? region;

  const toImage = (e: React.PointerEvent) => {
    const b = svgRef.current!.getBoundingClientRect();
    return {
      x: Math.min(width, Math.max(0, ((e.clientX - b.left) / b.width) * width)),
      y: Math.min(height, Math.max(0, ((e.clientY - b.top) / b.height) * height)),
    };
  };

  const rectFrom = (x0: number, y0: number, x1: number, y1: number): Region => ({
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.max(MIN, Math.abs(x1 - x0)),
    h: Math.max(MIN, Math.abs(y1 - y0)),
  });

  const onDown = (e: React.PointerEvent, target: "bg" | "body" | number) => {
    if (!editable) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toImage(e);
    if (target === "bg" || !active) drag.current = { kind: "new", x0: p.x, y0: p.y };
    else if (target === "body") drag.current = { kind: "move", dx: p.x - active.x, dy: p.y - active.y };
    else {
      const corners = [
        [active.x, active.y],
        [active.x + active.w, active.y],
        [active.x, active.y + active.h],
        [active.x + active.w, active.y + active.h],
      ];
      const opposite = corners[3 - target];
      drag.current = { kind: "corner", ax: opposite[0], ay: opposite[1] };
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !onChange) return;
    const p = toImage(e);
    if (d.kind === "new") onChange(rectFrom(d.x0, d.y0, p.x, p.y));
    else if (d.kind === "corner") onChange(rectFrom(d.ax, d.ay, p.x, p.y));
    else if (active) {
      const x = Math.min(width - active.w, Math.max(0, p.x - d.dx));
      const y = Math.min(height - active.h, Math.max(0, p.y - d.dy));
      onChange({ ...active, x, y });
    }
  };

  const onUp = () => (drag.current = null);
  const hs = Math.max(4, width / 70);

  return (
    <svg
      ref={svgRef}
      className={`overlay ${editable ? "editable" : ""}`}
      viewBox={`0 0 ${width} ${height}`}
      onPointerDown={(e) => onDown(e, "bg")}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {active && (
        <path
          className="dim"
          fillRule="evenodd"
          d={`M0 0H${width}V${height}H0Z M${active.x} ${active.y}h${active.w}v${active.h}h${-active.w}Z`}
        />
      )}
      {draft && region && (
        <rect className="region old" x={region.x} y={region.y} width={region.w} height={region.h} />
      )}
      {active && (
        <rect
          className={`region ${draft ? "draft" : ""}`}
          x={active.x}
          y={active.y}
          width={active.w}
          height={active.h}
          onPointerDown={(e) => onDown(e, "body")}
        />
      )}
      {active &&
        editable &&
        [
          [active.x, active.y],
          [active.x + active.w, active.y],
          [active.x, active.y + active.h],
          [active.x + active.w, active.y + active.h],
        ].map(([x, y], i) => (
          <rect key={i} className="handle" x={x - hs / 2} y={y - hs / 2} width={hs} height={hs} onPointerDown={(e) => onDown(e, i)} />
        ))}
      {highlight && (
        <ellipse
          className="hl"
          cx={highlight[1]}
          cy={highlight[2]}
          rx={highlight[3]}
          ry={highlight[4]}
          transform={`rotate(${highlight[5]} ${highlight[1]} ${highlight[2]})`}
        />
      )}
    </svg>
  );
}
