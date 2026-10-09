// r9: artifact visual — 2D map of texts (TF-IDF + PCA), coloured by label.
// Process 3: [human specify] r12 (brush a region) -> [tool_1 modify] r9_2 (zoomed map).
import { brush, extent, scaleLinear, select } from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Prediction } from "../../shared/types";
import { projectTexts } from "../../shared/tool1";
import { labelColor } from "../colors";

export interface Region {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

interface Props {
  predictions: Prediction[];
  labelOrder: string[];
  region: Region | null; // r12
  setRegion: (r: Region | null) => void;
  matches: Set<string> | null;
}

const W = 420;
const H = 300;
const PAD = 14;

export function MapChart(p: Props) {
  const points = useMemo(() => projectTexts(p.predictions.map((x) => ({ id: x.id, text: x.text }))), [p.predictions]);
  const byId = new Map(p.predictions.map((x) => [x.id, x]));
  const [hover, setHover] = useState<string | null>(null);
  const brushRef = useRef<SVGGElement>(null);

  const xs = extent(points, (d) => d.x) as [number, number];
  const ys = extent(points, (d) => d.y) as [number, number];
  const xDomain: [number, number] = p.region ? [p.region.x0, p.region.x1] : pad(xs);
  const yDomain: [number, number] = p.region ? [p.region.y0, p.region.y1] : pad(ys);
  const x = scaleLinear(xDomain, [PAD, W - PAD]);
  const y = scaleLinear(yDomain, [H - PAD, PAD]);

  useEffect(() => {
    if (!brushRef.current) return;
    const g = select(brushRef.current);
    const b = brush<unknown>()
      .extent([
        [0, 0],
        [W, H],
      ])
      .on("end", (event) => {
        if (!event.selection) return;
        const [[px0, py0], [px1, py1]] = event.selection as [[number, number], [number, number]];
        g.call(b.move, null);
        if (Math.abs(px1 - px0) < 4 || Math.abs(py1 - py0) < 4) return;
        p.setRegion({ x0: x.invert(px0), x1: x.invert(px1), y0: y.invert(py1), y1: y.invert(py0) });
      });
    g.call(b);
    return () => {
      g.on(".brush", null);
    };
  });

  const visible = points.filter((pt) => pt.x >= xDomain[0] && pt.x <= xDomain[1] && pt.y >= yDomain[0] && pt.y <= yDomain[1]);
  const hovered = hover ? byId.get(hover) : null;

  return (
    <figure className="chart">
      <figcaption>
        Text map <span className="rid">r9</span>
        <span className="muted"> drag to zoom (r12)</span>
        {p.region && (
          <button className="link" onClick={() => p.setRegion(null)}>
            reset zoom
          </button>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" className="map">
        <g ref={brushRef} />
        {visible.map((pt) => {
          const pred = byId.get(pt.id)!;
          const matched = p.matches?.has(pt.id);
          return (
            <circle
              key={pt.id}
              cx={x(pt.x)}
              cy={y(pt.y)}
              r={matched ? 7 : 5}
              fill={labelColor(pred.label, p.labelOrder)}
              stroke={matched ? "#222" : "white"}
              strokeWidth={matched ? 2 : 1}
              opacity={p.matches && !matched ? 0.2 : 0.9}
              onMouseEnter={() => setHover(pt.id)}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
      </svg>
      <div className="tooltip-line">
        {hovered ? (
          <>
            <b style={{ color: labelColor(hovered.label, p.labelOrder) }}>{hovered.label}</b> ({hovered.confidence.toFixed(2)}) — {hovered.text}
          </>
        ) : (
          <span className="muted">
            {visible.length} of {points.length} texts shown · hover a point to read it
          </span>
        )}
      </div>
      <div className="legend">
        {p.labelOrder.map((l) => (
          <span key={l}>
            <i style={{ background: labelColor(l, p.labelOrder) }} /> {l}
          </span>
        ))}
      </div>
    </figure>
  );
}

function pad([a, b]: [number, number]): [number, number] {
  if (a === undefined || b === undefined) return [-1, 1];
  const d = (b - a) * 0.05 || 1;
  return [a - d, b + d];
}
