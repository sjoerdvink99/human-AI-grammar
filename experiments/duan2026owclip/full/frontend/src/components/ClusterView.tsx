import * as d3 from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, CropItem, cropUrl, ProjectionPoint } from "../api";

interface Props {
  unknownCount: number;
  version: number; // bumps when the unknown pool changes
  onSelection: (items: CropItem[]) => void;
  onError: (e: unknown) => void;
}

const W = 560;
const H = 420;
const PAD = 14;

/**
 * Process 2: [tool_1 assign] K-means → [tool_1 translate] t-SNE scatter (cluster_overview_1)
 * → [human select] lasso_region_1 → [tool_2 select] selected_cluster_images_1.
 */
export default function ClusterView({ unknownCount, version, onSelection, onError }: Props) {
  const [points, setPoints] = useState<ProjectionPoint[]>([]);
  const [k, setK] = useState(8);
  const [loading, setLoading] = useState(false);
  const [lasso, setLasso] = useState<[number, number][]>([]);
  const [drawing, setDrawing] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [hover, setHover] = useState<{ p: ProjectionPoint; x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const x = useMemo(() => d3.scaleLinear().domain([0, 1]).range([PAD, W - PAD]), []);
  const y = useMemo(() => d3.scaleLinear().domain([0, 1]).range([H - PAD, PAD]), []);
  const color = d3.scaleOrdinal(d3.schemeTableau10);

  useEffect(() => {
    api.clusters().then((r) => setPoints(r.points)).catch(onError);
    setSelected(new Set());
    setLasso([]);
  }, [version]);

  const compute = () => {
    setLoading(true);
    api
      .makeClusters(k)
      .then((r) => {
        setPoints(r.points);
        setSelected(new Set());
        setLasso([]);
        onSelection([]);
      })
      .catch(onError)
      .finally(() => setLoading(false));
  };

  const toSvg = (e: React.PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };

  const finish = () => {
    setDrawing(false);
    if (lasso.length < 3) return;
    const poly = lasso.map(([px, py]) => [x.invert(px), y.invert(py)] as [number, number]);
    api
      .lasso(poly)
      .then((items) => {
        setSelected(new Set(items.map((i) => i.id)));
        onSelection(items);
      })
      .catch(onError);
  };

  const clusterSizes = d3.rollup(points, (v) => v.length, (p) => p.cluster);

  return (
    <div>
      <div className="toolbar">
        <label>
          clusters k
          <input type="number" min={2} max={30} value={k} onChange={(e) => setK(+e.target.value)} style={{ width: 52 }} />
        </label>
        <button className="primary" disabled={loading || unknownCount < 3} onClick={compute}>
          {loading ? "Clustering…" : points.length ? "Re-cluster" : "Cluster unknown crops"}
        </button>
        <span className="muted small">
          {points.length ? `${points.length} unknown crops · draw a lasso around a region` : "K-means + t-SNE on CLIP embeddings"}
        </span>
      </div>
      <div className="scatter-wrap">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="scatter"
          onPointerDown={(e) => {
            if (!points.length) return;
            (e.target as Element).setPointerCapture?.(e.pointerId);
            setDrawing(true);
            setLasso([toSvg(e)]);
            setHover(null);
          }}
          onPointerMove={(e) => drawing && setLasso((l) => [...l, toSvg(e)])}
          onPointerUp={finish}
        >
          <rect width={W} height={H} fill="var(--bg-chart)" />
          {points.map((p) => (
            <circle
              key={p.id}
              cx={x(p.x)}
              cy={y(p.y)}
              r={selected.has(p.id) ? 4.5 : 3.2}
              fill={color(String(p.cluster))}
              opacity={selected.size && !selected.has(p.id) ? 0.25 : 0.9}
              stroke={selected.has(p.id) ? "#111" : "none"}
              strokeWidth={0.8}
              onPointerEnter={() => !drawing && setHover({ p, x: x(p.x), y: y(p.y) })}
              onPointerLeave={() => setHover(null)}
            />
          ))}
          {lasso.length > 1 && (
            <path
              d={`M${lasso.map((p) => p.join(",")).join("L")}${drawing ? "" : "Z"}`}
              fill="rgba(40,90,200,0.08)"
              stroke="#2a5ac8"
              strokeDasharray="4 3"
            />
          )}
        </svg>
        {hover && (
          <div className="hover-thumb" style={{ left: `${(hover.x / W) * 100}%`, top: `${(hover.y / H) * 100}%` }}>
            <img src={cropUrl(hover.p.id)} alt="" />
            <div className="small">cluster {hover.p.cluster}</div>
          </div>
        )}
      </div>
      {points.length > 0 && (
        <div className="legend">
          {[...clusterSizes.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([c, n]) => (
              <span key={c}>
                <i style={{ background: color(String(c)) }} /> {c} <span className="muted">({n})</span>
              </span>
            ))}
        </div>
      )}
    </div>
  );
}
