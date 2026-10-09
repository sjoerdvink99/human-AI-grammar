// Process 3: human select (anchors*) → human specify (displacements*) → model_3 modify~ (adjusted_scheme)
import { useEffect, useRef, useState } from "react";
import { dragEdit } from "../api";
import type { Anchor, Displacement, Scheme } from "../domain/types";
import { IMAGE_H, IMAGE_W } from "../domain/types";
import { svgDataUrl } from "../tools/svg";
import { ReviewPair } from "./ReviewPair";

interface Props {
  scheme: Scheme;
  onAccept(svg: string, note: string): void;
}

export function DragPanel({ scheme, onAccept }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const [displacements, setDisplacements] = useState<Displacement[]>([]);
  const [dragging, setDragging] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => { setAnchors([]); setDisplacements([]); setResult(null); }, [scheme.id]);

  const point = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * IMAGE_W, y: ((e.clientY - r.top) / r.height) * IMAGE_H };
  };

  const onDown = (e: React.PointerEvent) => {
    const p = point(e);
    // Grab an existing target handle if close, else place a new anchor.
    const hit = anchors.findIndex((a, i) => Math.hypot(a.x + displacements[i].dx - p.x, a.y + displacements[i].dy - p.y) < 12);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (hit >= 0) { setDragging(hit); return; }
    setAnchors((a) => [...a, p]);
    setDisplacements((d) => [...d, { dx: 0, dy: 0 }]);
    setDragging(anchors.length);
  };
  const onMove = (e: React.PointerEvent) => {
    if (dragging === null) return;
    const p = point(e);
    const a = anchors[dragging];
    setDisplacements((d) => d.map((v, i) => (i === dragging ? { dx: p.x - a.x, dy: p.y - a.y } : v)));
  };

  const removeLast = () => { setAnchors((a) => a.slice(0, -1)); setDisplacements((d) => d.slice(0, -1)); };
  const moved = displacements.some((d) => Math.hypot(d.dx, d.dy) > 3);

  const run = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      const { svg } = await dragEdit({ scheme: scheme.svg, anchors, displacements });
      setResult(svg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <ReviewPair
        before={scheme.svg}
        after={result}
        afterLabel="adjusted_scheme"
        onAccept={() => { onAccept(result, `Drag: ${anchors.length} point(s)`); setResult(null); setAnchors([]); setDisplacements([]); }}
        onDiscard={() => setResult(null)}
        onRetry={run}
        busy={busy}
      />
    );
  }

  return (
    <div className="panel-body">
      <p className="hint">Press on a feature to place a handle and drag to where it should go. Drag the arrow head again to adjust.</p>
      <div className="scheme-stage">
        <img src={svgDataUrl(scheme.svg)} alt="current scheme" draggable={false} />
        <svg
          ref={svgRef}
          className="overlay"
          viewBox={`0 0 ${IMAGE_W} ${IMAGE_H}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={() => setDragging(null)}
        >
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#2fd3ff" />
            </marker>
          </defs>
          {anchors.map((a, i) => {
            const d = displacements[i];
            return (
              <g key={i}>
                <line x1={a.x} y1={a.y} x2={a.x + d.dx} y2={a.y + d.dy} stroke="#2fd3ff" strokeWidth={3} markerEnd="url(#arrow)" />
                <circle cx={a.x} cy={a.y} r={7} fill="#ff3d6e" stroke="white" strokeWidth={2} />
                <circle cx={a.x + d.dx} cy={a.y + d.dy} r={6} fill="#2fd3ff" stroke="white" strokeWidth={2} />
                <text x={a.x + 9} y={a.y - 9} fill="white" fontSize={14} stroke="black" strokeWidth={0.6}>{i + 1}</text>
              </g>
            );
          })}
        </svg>
        {busy && <div className="busy-overlay">model_3 is moving the content…</div>}
      </div>
      <div className="row">
        <button onClick={removeLast} disabled={!anchors.length || busy}>Undo point</button>
        <button onClick={() => { setAnchors([]); setDisplacements([]); }} disabled={!anchors.length || busy}>Clear</button>
        <span className="grow" />
        <button className="primary" onClick={run} disabled={!moved || busy}>{busy ? "Adjusting…" : "Apply drag edit"}</button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
