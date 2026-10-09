import { useMemo, useRef, useState } from "react";
import type { Dataset, Doc } from "../lib/types";
import { project2d } from "../lib/project";
import { ResultsTable } from "./ResultsTable";

/** Process 7: r1 + r4 -> r33 positions -> r34 scatter -> r35 brush -> r36 rows -> r37 table. */
export function MapTab({
  dataset,
  docs,
  embeddings,
  metaColumns,
  colorBy,
}: {
  dataset: Dataset;
  docs: Doc[];
  embeddings: number[][] | null;
  metaColumns: string[];
  colorBy: Map<number, number> | null;
}) {
  const positions = useMemo(() => (embeddings ? project2d(embeddings) : []), [embeddings]); // r33
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null); // r35
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  if (!embeddings) return <section className="card"><p className="warn">Embed the dataset first (process 1) to see the map.</p></section>;

  const W = 640, H = 460, P = 20;
  const xs = positions.map((p) => p[0]), ys = positions.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (v: number) => P + ((v - minX) / (maxX - minX || 1)) * (W - 2 * P);
  const sy = (v: number) => P + ((v - minY) / (maxY - minY || 1)) * (H - 2 * P);
  const pt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const inBrush = (i: number) => {
    if (!brush) return false;
    const x = sx(positions[i][0]), y = sy(positions[i][1]);
    return x >= Math.min(brush.x0, brush.x1) && x <= Math.max(brush.x0, brush.x1) && y >= Math.min(brush.y0, brush.y1) && y <= Math.max(brush.y0, brush.y1);
  };
  const selected = brush ? docs.filter((_, i) => inBrush(i)) : []; // r36
  const palette = ["#3b6fd8", "#d8703b", "#3ba86b", "#a33bd8", "#d83b6f", "#8a7a2a", "#2a8a8a", "#666"];

  return (
    <div className="stack">
      <section className="card">
        <h3>Map of all rows</h3>
        <p className="hint">Drag to select a region. {colorBy ? "Colour = theme from the Themes tab." : ""}</p>
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          className="map"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            const p = pt(e);
            drag.current = p;
            setBrush({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const p = pt(e);
            setBrush({ x0: drag.current.x, y0: drag.current.y, x1: p.x, y1: p.y });
          }}
          onPointerUp={() => {
            drag.current = null;
            if (brush && Math.abs(brush.x1 - brush.x0) < 3 && Math.abs(brush.y1 - brush.y0) < 3) setBrush(null);
          }}
        >
          {positions.map((p, i) => {
            const c = colorBy?.get(docs[i].rowId);
            return (
              <circle
                key={docs[i].rowId}
                cx={sx(p[0])}
                cy={sy(p[1])}
                r={hover === i ? 7 : 5}
                fill={c === undefined ? "#999" : palette[c % palette.length]}
                className={brush && !inBrush(i) ? "pt dim" : "pt"}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
              />
            );
          })}
          {brush && <rect className="brush" x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)} width={Math.abs(brush.x1 - brush.x0)} height={Math.abs(brush.y1 - brush.y0)} />}
        </svg>
        {hover !== null && <p className="tooltip">#{docs[hover].rowId}: {docs[hover].text}</p>}
      </section>
      {brush && (
        <section className="card">
          <ResultsTable title="Rows in the selected region (r37)" items={selected} dataset={dataset} metaColumns={metaColumns} csvName="map-selection.csv" />
        </section>
      )}
    </div>
  );
}
