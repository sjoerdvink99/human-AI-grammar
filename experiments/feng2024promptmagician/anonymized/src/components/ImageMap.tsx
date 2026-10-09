import { useMemo, useRef, useState } from "react";
import { svgUrl } from "../api";
import { cutTree } from "../shared/tools";
import type { LabelledNode, RunState } from "../shared/types";

export interface Highlight {
  ids: string[];
  source: string;
}
/** r18_3 viewport in layout units (0–1). */
export interface Viewport {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export const FULL_VIEW: Viewport = { x0: 0, y0: 0, x1: 1, y1: 1 };

interface Props {
  run: RunState | null;
  highlight: Highlight | null;
  setHighlight: (h: Highlight | null) => void;
  viewport: Viewport;
  setViewport: (v: Viewport) => void;
  selection: string[];
  setSelection: (s: string[]) => void;
  onOpen: (id: string) => void;
  onKeyword: (k: string) => void;
}

const W = 1000;

function hull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

const CLUSTER_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#b07aa1", "#76b7b2", "#edc948", "#9c755f", "#ff9da7", "#bab0ac"];

/** r18 — the image map: layout (r12) + cluster tree (r13/r17) + labels (r16) + images (r5). */
export default function ImageMap(p: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [mode, setMode] = useState<"select" | "zoom">("select");
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const result = p.run?.result;
  const vp = p.viewport;
  const span = vp.x1 - vp.x0;
  const n = result?.images.length ?? 12;
  const thumb = Math.max(48, Math.min(120, 360 / Math.sqrt(n))) * Math.pow(span, 0.6);

  const pos = useMemo(() => new Map(result?.layout.map((l) => [l.imageId, l]) ?? []), [result]);

  // process 4: finer cluster cut when zoomed in (r18_3)
  const clusters = useMemo(() => {
    if (!result) return [];
    const k = Math.max(2, Math.min(result.images.length, Math.round(3 / span)));
    return cutTree<LabelledNode>(result.labelledTree, k)
      .filter((c) => c.imageIds.length >= 2)
      .map((c, i) => {
        const pts = c.imageIds.map((id) => pos.get(id)).filter(Boolean).map((l) => [l!.x * W, l!.y * W] as [number, number]);
        const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
        const cy = pts.reduce((s, q) => s + q[1], 0) / pts.length;
        const top = Math.min(...pts.map((q) => q[1]));
        return { node: c, pts, cx, cy, top, color: CLUSTER_COLORS[i % CLUSTER_COLORS.length] };
      });
  }, [result, span, pos]);

  const toWorld = (e: React.MouseEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const w = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: w.x / W, y: w.y / W };
  };

  const onDown = (e: React.MouseEvent) => {
    if (!result) return;
    const w = toWorld(e);
    setBrush({ x0: w.x, y0: w.y, x1: w.x, y1: w.y });
  };
  const onMove = (e: React.MouseEvent) => {
    if (!brush) return;
    const w = toWorld(e);
    setBrush({ ...brush, x1: w.x, y1: w.y });
  };
  const onUp = (e: React.MouseEvent) => {
    if (!brush || !result) return setBrush(null);
    const r = norm(brush);
    setBrush(null);
    if (r.x1 - r.x0 < 0.01 && r.y1 - r.y0 < 0.01) {
      if (mode === "select" && !e.shiftKey) p.setSelection([]);
      return;
    }
    if (mode === "select") {
      // [human select] → r19*
      const ids = result.layout.filter((l) => l.x >= r.x0 && l.x <= r.x1 && l.y >= r.y0 && l.y <= r.y1).map((l) => l.imageId);
      p.setSelection(e.shiftKey ? [...new Set([...p.selection, ...ids])] : ids);
    } else {
      // process 4: [human select] r32 → [tool modify] r18_3
      const s = Math.max(r.x1 - r.x0, r.y1 - r.y0, 0.08);
      const cx = (r.x0 + r.x1) / 2;
      const cy = (r.y0 + r.y1) / 2;
      p.setViewport({ x0: cx - s / 2, y0: cy - s / 2, x1: cx + s / 2, y1: cy + s / 2 });
    }
  };

  if (!p.run) {
    return (
      <div className="map empty">
        <div>
          <h2>No images yet</h2>
          <p className="muted">Write a prompt on the left and press Generate. Similar prompts are retrieved from the prompt database, images are generated for each variant, and the results are laid out on this map by similarity.</p>
        </div>
      </div>
    );
  }

  if (!result) {
    const total = p.run.requests.length || 1;
    const done = p.run.images.length + p.run.failed.length;
    return (
      <div className="map loading">
        <div className="progress">
          <div className="bar" style={{ width: `${(100 * done) / total}%` }} />
        </div>
        <div className="status">{p.run.status === "error" ? `Error: ${p.run.error}` : p.run.message}</div>
        <div className="grid">
          {p.run.requests.map((r) => {
            const im = p.run!.images.find((i) => i.requestId === r.id);
            const failed = p.run!.failed.includes(r.id);
            return (
              <div key={r.id} className={`tile ${im ? "" : "pending"} ${failed ? "failed" : ""}`} title={r.prompt}>
                {im ? <img src={svgUrl(im.svg)} alt={r.prompt} /> : <span>{failed ? "failed" : "…"}</span>}
                <div className="cap">{r.prompt}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const hl = p.highlight ? new Set(p.highlight.ids) : null;
  const sel = new Set(p.selection);
  const b = brush ? norm(brush) : null;

  return (
    <div className="map">
      <div className="toolbar">
        <div className="seg">
          <button className={mode === "select" ? "on" : ""} onClick={() => setMode("select")} title="Drag to select images (shift adds)">
            ⬚ Select
          </button>
          <button className={mode === "zoom" ? "on" : ""} onClick={() => setMode("zoom")} title="Drag a region to zoom in">
            🔍 Zoom
          </button>
        </div>
        {span < 1 && <button onClick={() => p.setViewport(FULL_VIEW)}>Reset zoom</button>}
        {p.highlight && (
          <span className="hlinfo">
            Highlight: {p.highlight.source} ({p.highlight.ids.length}) <button onClick={() => p.setHighlight(null)}>×</button>
          </span>
        )}
        <span className="muted small grow">
          {result.images.length} images · {p.selection.length} selected · relevance ring = match with prompt
        </span>
      </div>
      <svg
        ref={svgRef}
        className={`mapsvg mode-${mode}`}
        viewBox={`${vp.x0 * W - thumb / 2} ${vp.y0 * W - thumb / 2} ${span * W + thumb} ${(vp.y1 - vp.y0) * W + thumb}`}
        preserveAspectRatio="xMidYMid meet"
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={() => setBrush(null)}
      >
        {clusters.map((c) => {
          const h = hull(c.pts);
          const pad = thumb * 0.75;
          const path = h.length >= 3 ? h : c.pts;
          return (
            <g key={c.node.id}>
              {path.length >= 2 && (
                <polygon
                  points={path.map((q) => `${q[0]},${q[1]}`).join(" ")}
                  fill={c.color}
                  fillOpacity={0.12}
                  stroke={c.color}
                  strokeOpacity={0.35}
                  strokeWidth={pad * 2}
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}
        {result.layout.map((l) => {
          const im = result.images.find((i) => i.id === l.imageId)!;
          const rec = result.records.find((r) => r.imageId === l.imageId);
          const dim = hl && !hl.has(l.imageId);
          const x = l.x * W - thumb / 2;
          const y = l.y * W - thumb / 2;
          return (
            <g
              key={l.imageId}
              className="node"
              opacity={dim ? 0.2 : 1}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                if (e.shiftKey) p.setSelection(sel.has(l.imageId) ? p.selection.filter((x) => x !== l.imageId) : [...p.selection, l.imageId]);
                else p.onOpen(l.imageId); // process 6: [human select] r35
              }}
            >
              <title>{rec?.request.prompt}</title>
              <rect
                x={x - thumb * 0.06}
                y={y - thumb * 0.06}
                width={thumb * 1.12}
                height={thumb * 1.12}
                rx={thumb * 0.08}
                fill="white"
                stroke={sel.has(l.imageId) ? "#1d4ed8" : hl?.has(l.imageId) ? "#f59e0b" : `rgba(34,139,34,${0.2 + 0.8 * (rec?.relevance ?? 0)})`}
                strokeWidth={thumb * (sel.has(l.imageId) || hl?.has(l.imageId) ? 0.09 : 0.05)}
              />
              <image href={svgUrl(im.svg)} x={x} y={y} width={thumb} height={thumb} />
            </g>
          );
        })}
        {clusters
          .filter((c) => c.cx >= vp.x0 * W && c.cx <= vp.x1 * W && c.cy >= vp.y0 * W && c.cy <= vp.y1 * W)
          .map((c) => {
            const fs = thumb * 0.26;
            const kws = c.node.label.split(" · ");
            return (
              <text key={`l-${c.node.id}`} x={c.cx} y={c.top - thumb * 0.75} textAnchor="middle" fontSize={fs} className="clabel">
                {kws.map((k, i) => (
                  <tspan
                    key={k}
                    fill={c.color}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => k !== "(shared prompt only)" && p.onKeyword(k)} // process 5: [human select] r33
                  >
                    {i > 0 ? " · " : ""}
                    {k}
                  </tspan>
                ))}
              </text>
            );
          })}
        {b && (
          <rect
            x={b.x0 * W}
            y={b.y0 * W}
            width={(b.x1 - b.x0) * W}
            height={(b.y1 - b.y0) * W}
            className={mode === "zoom" ? "brush zoom" : "brush"}
            strokeWidth={2 * span}
          />
        )}
      </svg>
      <div className="mapfoot muted small">
        Click an image for details · shift-click to add to selection · click a cluster keyword to highlight matching images
      </div>
    </div>
  );
}

function norm(b: { x0: number; y0: number; x1: number; y1: number }) {
  return { x0: Math.min(b.x0, b.x1), y0: Math.min(b.y0, b.y1), x1: Math.max(b.x0, b.x1), y1: Math.max(b.y0, b.y1) };
}
