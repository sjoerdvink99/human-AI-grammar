import { useMemo, useRef, useState } from "react";
import { api, CLUSTER_COLORS, cropUrl, type AppState, type Crop } from "../api";
import CropGrid from "../components/CropGrid";
import type { ViewProps } from "../App";

export default function DiscoverView(props: ViewProps) {
  const [tab, setTab] = useState<"map" | "example">("map");
  return (
    <section>
      <h2>Discover and name a concept</h2>
      <div className="tabs">
        <button className={tab === "map" ? "active" : ""} onClick={() => setTab("map")}>Explore the map (P2)</button>
        <button className={tab === "example" ? "active" : ""} onClick={() => setTab("example")}>Start from an example (P3)</button>
      </div>
      {props.state.r4Ids.length === 0 ? (
        <p className="muted">Ingest and process images first.</p>
      ) : tab === "map" ? (
        <MapTab {...props} />
      ) : (
        <ExampleTab {...props} />
      )}
    </section>
  );
}

/** human assign → r10: the naming form shared by P2 and P3 */
function NameConcept({ seedIds, source, run, busy, go, state }: ViewProps & { seedIds: string[]; source: "map" | "example" }) {
  const [name, setName] = useState("");
  const replacing = state.concept && state.concept.name !== name;
  return (
    <form
      className="row name-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (replacing && state.concept?.phrases && !confirm(`Replace concept "${state.concept.name}" and its downstream work?`)) return;
        run(async () => {
          const s = await api.post("/api/concept", { name, source, seedIds });
          go("describe");
          return s;
        });
      }}
    >
      <label>
        Name what these {seedIds.length} images have in common (r10):
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. striped objects" minLength={2} maxLength={60} required />
      </label>
      <button className="primary" disabled={busy || seedIds.length === 0 || name.trim().length < 2}>Save concept</button>
    </form>
  );
}

// ------------------------------------------------------------------ Process 2
function MapTab(props: ViewProps) {
  const { state, run, busy } = props;
  const [k, setK] = useState(6);
  const [lasso, setLasso] = useState<[number, number][]>([]); // r8, in SVG coords
  const [drawing, setDrawing] = useState(false);
  const [hover, setHover] = useState<Crop | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const W = 640, H = 460, P = 24;

  const crops = useMemo(() => state.crops.filter((c) => state.projection?.[c.id]), [state]);
  const pts = useMemo(() => layout(crops, state, W, H, P), [crops, state]);

  // tool_2 select: crops inside the lasso → r9
  const r9 = useMemo(
    () => (lasso.length > 2 ? crops.filter((c) => pointInPolygon(pts[c.id], lasso)) : []),
    [lasso, crops, pts],
  );

  const toSvg = (e: React.MouseEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height] as [number, number];
  };

  return (
    <>
      <div className="row">
        <label>
          clusters k = <input type="number" min={1} max={12} value={k} onChange={(e) => setK(Number(e.target.value))} style={{ width: 56 }} />
        </label>
        <button className="primary" disabled={busy} onClick={() => run(() => api.post("/api/map", { k }))}>
          {state.projection ? "Recompute map" : "Compute map"}
        </button>
        <span className="muted small">tool_1 assigns clusters (r6) and projects embeddings to 2-D (r7). Drag to lasso a region (r8).</span>
      </div>
      {state.projection && (
        <div className="map-wrap">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="map"
            onMouseDown={(e) => {
              setDrawing(true);
              setLasso([toSvg(e)]);
            }}
            onMouseMove={(e) => drawing && setLasso((l) => [...l, toSvg(e)])}
            onMouseUp={() => setDrawing(false)}
            onMouseLeave={() => setDrawing(false)}
          >
            <rect width={W} height={H} fill="#fafafa" />
            {crops.map((c) => {
              const [x, y] = pts[c.id];
              const inSel = r9.some((s) => s.id === c.id);
              return (
                <g key={c.id} onMouseEnter={() => setHover(c)} onMouseLeave={() => setHover(null)}>
                  <circle cx={x} cy={y} r={inSel ? 8 : 6} fill={CLUSTER_COLORS[(state.clusters?.[c.id] ?? 0) % CLUSTER_COLORS.length]} stroke={inSel ? "#000" : "#fff"} strokeWidth={inSel ? 2 : 1} />
                </g>
              );
            })}
            {lasso.length > 1 && (
              <polygon points={lasso.map((p) => p.join(",")).join(" ")} fill="rgba(37,99,235,0.08)" stroke="#2563eb" strokeDasharray="4 3" />
            )}
          </svg>
          <div className="hover-card">
            {hover ? (
              <>
                <img src={cropUrl(hover)} />
                <div className="small">{hover.caption}</div>
                <div className="small muted">cluster {state.clusters?.[hover.id]} · {hover.category}</div>
              </>
            ) : (
              <span className="muted small">Hover a point to preview it.</span>
            )}
          </div>
        </div>
      )}
      {r9.length > 0 && (
        <>
          <h3>Lassoed images (r9) · {r9.length}</h3>
          <CropGrid crops={r9} size={80} />
          <NameConcept {...props} seedIds={r9.map((c) => c.id)} source="map" />
        </>
      )}
    </>
  );
}

function layout(crops: Crop[], state: AppState, W: number, H: number, P: number) {
  const xs = crops.map((c) => state.projection![c.id][0]);
  const ys = crops.map((c) => state.projection![c.id][1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const out: Record<string, [number, number]> = {};
  crops.forEach((c, i) => {
    out[c.id] = [P + ((xs[i] - x0) / (x1 - x0 || 1)) * (W - 2 * P), P + ((ys[i] - y0) / (y1 - y0 || 1)) * (H - 2 * P)];
  });
  return out;
}

export function pointInPolygon([x, y]: [number, number], poly: [number, number][]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ------------------------------------------------------------------ Process 3
function ExampleTab(props: ViewProps) {
  const { state, run, busy } = props;
  const [r11, setR11] = useState<string[]>([]);
  const [seed, setSeed] = useState(3);
  const [r12, setR12] = useState<string | null>(null);
  const [k, setK] = useState(12);
  const [r13, setR13] = useState<{ id: string; sim: number }[]>([]);
  const byId = useMemo(() => new Map(state.crops.map((c) => [c.id, c])), [state.crops]);

  const sample = (s: number) =>
    run(async () => {
      const out = await api.get<{ r11: string[] }>(`/api/sample?k=12&seed=${s}`);
      setR11(out.r11);
      setSeed(s);
      setR12(null);
      setR13([]);
    });
  const match = (id: string, kk = k) =>
    run(async () => {
      setR12(id);
      const out = await api.post<{ r13: { id: string; sim: number }[] }>("/api/match", { id, k: kk });
      setR13(out.r13);
    });

  return (
    <>
      <div className="row">
        <button className="primary" disabled={busy} onClick={() => sample(r11.length ? seed + 1 : seed)}>
          {r11.length ? "Show another sample" : "Show a diverse sample"}
        </button>
        <span className="muted small">tool_2 picks a diverse sample (r11). Click the one that shows what you have in mind (r12).</span>
      </div>
      <CropGrid crops={r11.map((id) => byId.get(id)!).filter(Boolean)} selected={new Set(r12 ? [r12] : [])} onToggle={(id) => match(id)} empty="" />
      {r12 && (
        <>
          <div className="row">
            <h3 style={{ margin: 0 }}>Most similar images (r13)</h3>
            <label className="small">
              k = <input type="range" min={3} max={40} value={k} onChange={(e) => setK(Number(e.target.value))} onMouseUp={() => match(r12, k)} /> {k}
            </label>
          </div>
          <CropGrid crops={r13.map((m) => byId.get(m.id)!).filter(Boolean)} size={80} note={(c) => r13.find((m) => m.id === c.id)!.sim.toFixed(2)} />
          <NameConcept {...props} seedIds={r13.map((m) => m.id)} source="example" />
        </>
      )}
    </>
  );
}
