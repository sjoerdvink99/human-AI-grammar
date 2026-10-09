// r21 — artifact visual: paragraphs × theme labels matrix (sequential single hue = strength).
import { useState } from "react";
import type { ThemeMap as ThemeMapData } from "../../shared/types.ts";

const CELL = 26;
const GAP = 2;

export function ThemeMap({
  data,
  selectedLabelId,
  onSelectLabel,
  onFocusParagraph,
}: {
  data: ThemeMapData;
  selectedLabelId: string | null;
  onSelectLabel: (id: string) => void;
  onFocusParagraph: (id: string) => void;
}) {
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const left = 34;
  const top = 110;
  const width = left + data.cols.length * (CELL + GAP) + 10;
  const height = top + data.rows.length * (CELL + GAP) + 6;
  const strength = (pid: string, lid: string) => data.cells.find((c) => c.paragraphId === pid && c.labelId === lid)?.strength ?? 0;

  return (
    <div className="theme-map" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label="Theme map: how strongly each paragraph addresses each theme">
        {data.cols.map((c, j) => {
          const x = left + j * (CELL + GAP) + CELL / 2;
          return (
            <g key={c.labelId} className="col-head" onClick={() => onSelectLabel(c.labelId)} style={{ cursor: "pointer" }}>
              <text
                x={x}
                y={top - 8}
                transform={`rotate(-50 ${x} ${top - 8})`}
                className={selectedLabelId === c.labelId ? "map-label sel" : "map-label"}
              >
                {c.name.length > 18 ? c.name.slice(0, 17) + "…" : c.name}
              </text>
            </g>
          );
        })}
        {data.rows.map((r, i) => {
          const y = top + i * (CELL + GAP);
          return (
            <g key={r.paragraphId}>
              <text x={left - 8} y={y + CELL / 2 + 4} textAnchor="end" className="map-row" onClick={() => onFocusParagraph(r.paragraphId)} style={{ cursor: "pointer" }}>
                {r.index + 1}
              </text>
              {data.cols.map((c, j) => {
                const s = strength(r.paragraphId, c.labelId);
                const x = left + j * (CELL + GAP);
                return (
                  <rect
                    key={c.labelId}
                    x={x}
                    y={y}
                    width={CELL}
                    height={CELL}
                    rx={4}
                    fill={s > 0 ? `rgba(29, 78, 216, ${0.15 + 0.85 * s})` : "var(--empty-cell)"}
                    stroke={selectedLabelId === c.labelId ? "var(--ink)" : "none"}
                    strokeWidth={selectedLabelId === c.labelId ? 1 : 0}
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      onSelectLabel(c.labelId);
                      onFocusParagraph(r.paragraphId);
                    }}
                    onMouseMove={(e) => {
                      const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setHover({
                        x: e.clientX - box.left + 12,
                        y: e.clientY - box.top + 12,
                        text: `¶${r.index + 1} · ${c.name}: ${s > 0 ? s.toFixed(2) : "not addressed"}\n${r.preview}`,
                      });
                    }}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
      {hover && <div className="tooltip" style={{ left: hover.x, top: hover.y }}>{hover.text}</div>}
      <div className="legend small muted">
        <span className="swatch" style={{ background: "var(--empty-cell)" }} /> none
        <span className="swatch" style={{ background: "rgba(29,78,216,0.4)" }} /> weak
        <span className="swatch" style={{ background: "rgba(29,78,216,1)" }} /> strong
        · rows = paragraphs, columns = themes (click to select)
      </div>
    </div>
  );
}
