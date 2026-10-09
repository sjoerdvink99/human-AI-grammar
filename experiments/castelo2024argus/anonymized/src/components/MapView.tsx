// Process 6: r13 → compose r25 + r26* + r27* + r28 → translate r29 (map)
//            → human select r30 (drag a rectangle) → tool match → r29 + r17_2 + r31.
import { useMemo, useRef, useState } from "react";
import { scaleSequential } from "d3-scale";
import type { Dataset } from "../../shared/types.ts";
import { composeLayers, type Geography, type RegionSelection, type RegionSummary } from "../lib/spatial.ts";
import { fmt } from "./charts.tsx";

const W = 600;
const H = 400;
const S = 10; // px per km
const px = (x: number) => x * S;
const py = (y: number) => H - y * S;

function interpolateBlueRed(t: number) {
  const a = [47, 111, 223];
  const b = [214, 58, 58];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
}

export function MapView({
  ds,
  geo,
  summary,
  onRegion,
}: {
  ds: Dataset;
  geo: Geography;
  summary: RegionSummary | null; // r31
  onRegion: (r: RegionSelection | null) => void; // r30
}) {
  const layers = useMemo(() => composeLayers(ds, geo), [ds, geo]); // r25, r26*, r27*, r28
  const means = layers.stations.map((s) => s.mean);
  const color = scaleSequential(interpolateBlueRed).domain([Math.min(...means), Math.max(...means)]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ a: [number, number]; b: [number, number] } | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const toKm = (e: React.MouseEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    return [x / S, (H - y) / S];
  };
  const rect = (d: { a: [number, number]; b: [number, number] }): RegionSelection => ({
    x0: Math.min(d.a[0], d.b[0]),
    x1: Math.max(d.a[0], d.b[0]),
    y0: Math.min(d.a[1], d.b[1]),
    y1: Math.max(d.a[1], d.b[1]),
  });
  const shown = drag ? rect(drag) : summary?.region ?? null;

  return (
    <div className="map-wrap">
      <div>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          className="map"
          onMouseDown={(e) => {
            const p = toKm(e);
            setDrag({ a: p, b: p });
          }}
          onMouseMove={(e) => drag && setDrag({ ...drag, b: toKm(e) })}
          onMouseUp={() => {
            if (!drag) return;
            const r = rect(drag);
            setDrag(null);
            onRegion(r.x1 - r.x0 < 0.5 && r.y1 - r.y0 < 0.5 ? null : r);
          }}
          onMouseLeave={() => setDrag(null)}
        >
          {/* r25 base layer */}
          {layers.base.districts.map((d) => {
            const cx = d.polygon.reduce((s, p) => s + p[0], 0) / d.polygon.length;
            const cy = d.polygon.reduce((s, p) => s + p[1], 0) / d.polygon.length;
            return (
              <g key={d.name}>
                <polygon
                  points={d.polygon.map(([x, y]) => `${px(x)},${py(y)}`).join(" ")}
                  className={`district ${layers.base.covered.includes(d.name) ? "covered" : ""}`}
                />
                <text x={px(cx)} y={py(cy)} className="district-label" textAnchor="middle">
                  {d.name}
                </text>
              </g>
            );
          })}
          {/* r27* features */}
          {layers.features.map((f) => (
            <polyline key={f.name} points={f.line.map(([x, y]) => `${px(x)},${py(y)}`).join(" ")} className={f.kind}>
              <title>{f.name}</title>
            </polyline>
          ))}
          {/* r28 extent */}
          <rect
            x={px(layers.extent.x0)}
            y={py(layers.extent.y1)}
            width={px(layers.extent.x1 - layers.extent.x0)}
            height={(layers.extent.y1 - layers.extent.y0) * S}
            className="extent"
          />
          {/* r26* stations */}
          {layers.stations.map((p) => {
            const inSel = summary?.stations.some((s) => s.id === p.station.id);
            return (
              <g
                key={p.station.id}
                transform={`translate(${px(p.station.x)},${py(p.station.y)})`}
                onMouseEnter={() => setHover(p.station.id)}
                onMouseLeave={() => setHover(null)}
              >
                <circle r={inSel ? 8 : 6} fill={color(p.mean)} className={inSel ? "station sel" : "station"} />
                {hover === p.station.id && (
                  <text y={-11} textAnchor="middle" className="station-label">
                    {p.station.name} · {fmt(p.mean)} {ds.unit}
                  </text>
                )}
              </g>
            );
          })}
          {/* r30 selection */}
          {shown && <rect x={px(shown.x0)} y={py(shown.y1)} width={px(shown.x1 - shown.x0)} height={(shown.y1 - shown.y0) * S} className="region" />}
        </svg>
        <div className="legend">
          <span>
            <i style={{ background: color(Math.min(...means)) }} /> low mean ({fmt(Math.min(...means))})
          </span>
          <span>
            <i style={{ background: color(Math.max(...means)) }} /> high mean ({fmt(Math.max(...means))})
          </span>
          <span>
            <i className="swatch-river" /> river
          </span>
          <span>
            <i className="swatch-road" /> road
          </span>
          <span className="muted">Drag on the map to select a region.</span>
        </div>
      </div>
      <div className="record">
        <div className="field-label">Region selection</div>
        {!summary && <p className="muted">No region selected. Drag a rectangle over the stations you want to look at; the detail chart above updates to them.</p>}
        {summary && (
          <>
            <p>
              {summary.stations.length} station{summary.stations.length === 1 ? "" : "s"} in the region
              {summary.stats && (
                <>
                  {" "}
                  — mean <strong>{fmt(summary.stats.mean)} {ds.unit}</strong> vs {fmt(summary.datasetMean)} for the whole dataset
                  {` (${summary.stats.from} → ${summary.stats.to})`}
                </>
              )}
              .
            </p>
            <table>
              <thead>
                <tr>
                  <th>station</th>
                  <th>district</th>
                  <th>site</th>
                  <th>mean</th>
                </tr>
              </thead>
              <tbody>
                {summary.stations.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.district}</td>
                    <td>{s.siteType}</td>
                    <td>{fmt(s.mean)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="link" onClick={() => onRegion(null)}>
              Clear region
            </button>
          </>
        )}
      </div>
    </div>
  );
}
