// Spatial instruction inputs drawn on top of a chart's plot area.
import { useRef, useState, type PointerEvent } from "react";
import type { Brush, PatternSketch, PixelPoint } from "../types";
import type { Layout } from "../tools/layout";

function svgPoint(e: PointerEvent<SVGElement>): PixelPoint {
  const svg = (e.currentTarget as SVGElement).ownerSVGElement!;
  const r = svg.getBoundingClientRect();
  return { px: e.clientX - r.left, py: e.clientY - r.top };
}

/** [human specify] → r3: freehand stroke. */
export function SketchLayer({ layout, sketch, onSketch }: { layout: Layout; sketch: PatternSketch | null; onSketch: (s: PatternSketch) => void }) {
  const [live, setLive] = useState<PatternSketch | null>(null);
  const drawing = useRef(false);
  const pi = layout.plotInner;
  const pts = live ?? sketch;
  return (
    <g>
      <rect
        x={pi.x}
        y={pi.y}
        width={pi.w}
        height={pi.h}
        fill="transparent"
        style={{ cursor: "crosshair" }}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          drawing.current = true;
          setLive([svgPoint(e)]);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = svgPoint(e); // read the event before the state updater runs
          setLive((l) => [...(l ?? []), p]);
        }}
        onPointerUp={() => {
          drawing.current = false;
          if (live && live.length > 2) onSketch(live);
          setLive(null);
        }}
      />
      {pts && (
        <polyline points={pts.map((p) => `${p.px},${p.py}`).join(" ")} fill="none" stroke="#d6336c" strokeWidth={3} strokeLinecap="round" pointerEvents="none" />
      )}
    </g>
  );
}

/** [human specify] → r13: rectangle brush. */
export function BrushLayer({ layout, brush, onBrush }: { layout: Layout; brush: Brush | null; onBrush: (b: Brush) => void }) {
  const [live, setLive] = useState<Brush | null>(null);
  const pi = layout.plotInner;
  const b = live ?? brush;
  const clampX = (x: number) => Math.min(pi.x + pi.w, Math.max(pi.x, x));
  const clampY = (y: number) => Math.min(pi.y + pi.h, Math.max(pi.y, y));
  return (
    <g>
      <rect
        x={pi.x}
        y={pi.y}
        width={pi.w}
        height={pi.h}
        fill="transparent"
        style={{ cursor: "crosshair" }}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          const p = svgPoint(e);
          setLive({ x0: clampX(p.px), y0: clampY(p.py), x1: clampX(p.px), y1: clampY(p.py) });
        }}
        onPointerMove={(e) => {
          if (!live) return;
          const p = svgPoint(e);
          setLive({ ...live, x1: clampX(p.px), y1: clampY(p.py) });
        }}
        onPointerUp={() => {
          if (live && Math.abs(live.x1 - live.x0) > 4) onBrush(live);
          setLive(null);
        }}
      />
      {b && (
        <rect
          x={Math.min(b.x0, b.x1)}
          y={Math.min(b.y0, b.y1)}
          width={Math.abs(b.x1 - b.x0)}
          height={Math.abs(b.y1 - b.y0)}
          fill="#4269d0"
          fillOpacity={0.12}
          stroke="#4269d0"
          pointerEvents="none"
        />
      )}
    </g>
  );
}
