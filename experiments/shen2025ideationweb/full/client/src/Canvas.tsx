import { useEffect, useRef, useState } from 'react';
import type { Idea, IdeaMap } from '../../shared/types.ts';

export const NODE_W = 220;
export const NODE_H = 104;
/** Drag length (world px) that corresponds to target_distance = 1. */
export const DISTANCE_SCALE = 360;

export interface Pending {
  key: string;
  x: number;
  y: number;
  label: string;
  sourceId?: string;
  error?: string;
  retry?: () => void;
}

type Pt = { x: number; y: number };

interface Props {
  map: IdeaMap;
  pending: Pending[];
  focusedId: string | null;
  pathIds: Set<string>;
  finalSourceId: string | null;
  onBackgroundClick: () => void;
  onBackgroundDoubleClick: (world: Pt, screen: Pt) => void;
  onNodeClick: (id: string) => void;
  onExtend: (sourceId: string, distance: number, world: Pt, screen: Pt) => void;
  onNodeMove: (id: string, p: Pt) => void;
  onDismissPending: (key: string) => void;
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; tx: number; ty: number; moved: boolean }
  | { kind: 'node'; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean };

export function Canvas(p: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ tx: 0, ty: 0, k: 1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [override, setOverride] = useState<Record<string, Pt>>({});
  /** Process 4/5 gesture: after double-clicking a node, the cursor sets distance and placement. */
  const [extend, setExtend] = useState<{ id: string; cursor: Pt } | null>(null);

  // centre the world origin on first render
  useEffect(() => {
    const r = svgRef.current?.getBoundingClientRect();
    if (r) setView((v) => ({ ...v, tx: r.width / 2, ty: r.height / 2 }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExtend(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (s: Pt): Pt => ({ x: (s.x - view.tx) / view.k, y: (s.y - view.ty) / view.k });
  const posOf = (i: Idea): Pt => override[i.id] ?? { x: i.x, y: i.y };
  const byId = new Map(p.map.ideas.map((i) => [i.id, i]));

  const extendSource = extend ? byId.get(extend.id) : undefined;
  const extendDistance = extend && extendSource
    ? Math.min(1, Math.hypot(extend.cursor.x - posOf(extendSource).x, extend.cursor.y - posOf(extendSource).y) / DISTANCE_SCALE)
    : 0;

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || extend) return;
    setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty, moved: false });
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (extend) {
      setExtend({ ...extend, cursor: toWorld(local(e)) });
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    const moved = drag.moved || Math.hypot(dx, dy) > 4;
    if (drag.kind === 'pan') {
      setView({ ...view, tx: drag.tx + dx, ty: drag.ty + dy });
    } else if (moved) {
      setOverride({ ...override, [drag.id]: { x: drag.ox + dx / view.k, y: drag.oy + dy / view.k } });
    }
    if (moved !== drag.moved) setDrag({ ...drag, moved } as Drag);
  };

  const onMouseUp = (e: React.MouseEvent) => {
    if (extend && extendSource) {
      const src = posOf(extendSource);
      if (Math.hypot(extend.cursor.x - src.x, extend.cursor.y - src.y) > NODE_H / 2) {
        p.onExtend(extend.id, Math.round(extendDistance * 100) / 100, extend.cursor, local(e));
        setExtend(null);
      }
      return;
    }
    if (!drag) return;
    if (drag.kind === 'pan' && !drag.moved && e.detail < 2) p.onBackgroundClick();
    if (drag.kind === 'node') {
      if (drag.moved && override[drag.id]) p.onNodeMove(drag.id, override[drag.id]);
      else if (!drag.moved && e.detail < 2) p.onNodeClick(drag.id);
    }
    setDrag(null);
  };

  const onWheel = (e: React.WheelEvent) => {
    const s = local(e);
    const k = Math.max(0.3, Math.min(2.5, view.k * Math.exp(-e.deltaY * 0.0015)));
    setView({ k, tx: s.x - ((s.x - view.tx) / view.k) * k, ty: s.y - ((s.y - view.ty) / view.k) * k });
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (extend) return;
    const s = local(e);
    p.onBackgroundDoubleClick(toWorld(s), s);
  };

  // keep overrides only until the map catches up
  useEffect(() => setOverride({}), [p.map]);

  const pathEdge = (s: string, t: string) => p.pathIds.has(s) && p.pathIds.has(t);

  return (
    <svg
      ref={svgRef}
      className={`canvas ${extend ? 'extending' : ''}`}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={() => setDrag(null)}
      onDoubleClick={onDoubleClick}
      onWheel={onWheel}
    >
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#8a94a6" />
        </marker>
        <marker id="arrow-hl" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#e8590c" />
        </marker>
        <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="#d5dbe5" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
      <g transform={`translate(${view.tx},${view.ty}) scale(${view.k})`}>
        {/* derivation edges, weighted by analogical distance */}
        {p.map.edges.map((e) => {
          const s = byId.get(e.source), t = byId.get(e.target);
          if (!s || !t) return null;
          const a = posOf(s), b = posOf(t);
          const end = clipToBox(a, b);
          const hl = pathEdge(e.source, e.target);
          return (
            <g key={`${e.source}-${e.target}`} className={`edge ${hl ? 'hl' : ''}`}>
              <line x1={a.x} y1={a.y} x2={end.x} y2={end.y} strokeWidth={1.5 + (1 - e.distance) * 3}
                strokeDasharray={e.distanceKind === 'computed' ? '6 4' : undefined}
                markerEnd={`url(#${hl ? 'arrow-hl' : 'arrow'})`} />
              <g transform={`translate(${(a.x + b.x) / 2},${(a.y + b.y) / 2})`}>
                <rect x={-30} y={-11} width={60} height={22} rx={11} />
                <text textAnchor="middle" dy="4">
                  <title>{e.distanceKind === 'computed' ? 'computed analogical distance (embedding)' : 'target analogical distance'}</title>
                  d {e.distance.toFixed(2)}{e.distanceKind === 'computed' ? '*' : ''}
                </text>
              </g>
            </g>
          );
        })}

        {/* pending generations (~): placeholders with loading / error state */}
        {p.pending.map((g) => {
          const src = g.sourceId ? byId.get(g.sourceId) : undefined;
          return (
            <g key={g.key}>
              {src && <line className="edge-pending" x1={posOf(src).x} y1={posOf(src).y} x2={g.x} y2={g.y} />}
              <foreignObject x={g.x - NODE_W / 2} y={g.y - NODE_H / 2} width={NODE_W} height={NODE_H}>
                <div className={`node pending ${g.error ? 'failed' : ''}`} onMouseDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                  {g.error ? (
                    <>
                      <div className="pending-err" title={g.error}>Generation failed: {g.error}</div>
                      <div className="row">
                        {g.retry && <button onClick={g.retry}>Retry</button>}
                        <button onClick={() => p.onDismissPending(g.key)}>Dismiss</button>
                      </div>
                    </>
                  ) : (
                    <><div className="spinner" /> <span>{g.label}</span></>
                  )}
                </div>
              </foreignObject>
            </g>
          );
        })}

        {/* ideas */}
        {p.map.ideas.map((i) => {
          const q = posOf(i);
          const cls = [
            'node', i.origin,
            p.focusedId === i.id ? 'focused' : '',
            p.pathIds.has(i.id) ? 'on-path' : '',
            p.pathIds.size > 0 && !p.pathIds.has(i.id) ? 'dim' : '',
            p.finalSourceId === i.id ? 'final' : '',
            extend?.id === i.id ? 'extend-src' : '',
          ].join(' ');
          return (
            <foreignObject key={i.id} x={q.x - NODE_W / 2} y={q.y - NODE_H / 2} width={NODE_W} height={NODE_H}>
              <div
                className={cls}
                onMouseDown={(e) => {
                  if (e.button !== 0 || extend) return;
                  e.stopPropagation();
                  setDrag({ kind: 'node', id: i.id, sx: e.clientX, sy: e.clientY, ox: q.x, oy: q.y, moved: false });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!extend) setExtend({ id: i.id, cursor: q });
                }}
                title="Click: show path · Double-click then move: extend by analogy"
              >
                <div className="node-head">
                  <span className="badge">#{i.order}</span>
                  <span className={`origin ${i.origin}`}>{i.origin === 'ai' ? 'AI' : 'Human'}</span>
                  <span className="kind">{i.kind}</span>
                  {p.finalSourceId === i.id && <span className="final-star" title="chosen final concept">★</span>}
                </div>
                <div className="node-object">{i.object}</div>
                <div className="node-function">{i.function}</div>
              </div>
            </foreignObject>
          );
        })}

        {/* analogy distance gesture */}
        {extend && extendSource && (() => {
          const s = posOf(extendSource);
          return (
            <g className="extend-guide" pointerEvents="none">
              {[0.25, 0.5, 0.75, 1].map((r) => (
                <g key={r}>
                  <circle cx={s.x} cy={s.y} r={r * DISTANCE_SCALE} />
                  <text x={s.x + r * DISTANCE_SCALE + 4} y={s.y - 4}>{r.toFixed(2)}</text>
                </g>
              ))}
              <line x1={s.x} y1={s.y} x2={extend.cursor.x} y2={extend.cursor.y} />
              <g transform={`translate(${extend.cursor.x + 12},${extend.cursor.y - 12})`}>
                <rect x={0} y={-16} width={150} height={24} rx={6} />
                <text x={8} y={0}>distance {extendDistance.toFixed(2)} · click to place</text>
              </g>
            </g>
          );
        })()}
      </g>
    </svg>
  );
}

/** End point of an edge a->b, stopped at the border of b's node box. */
function clipToBox(a: Pt, b: Pt): Pt {
  const dx = a.x - b.x, dy = a.y - b.y;
  if (dx === 0 && dy === 0) return b;
  const sx = (NODE_W / 2 + 4) / Math.abs(dx || 1e-9), sy = (NODE_H / 2 + 4) / Math.abs(dy || 1e-9);
  const s = Math.min(sx, sy, 1);
  return { x: b.x + dx * s, y: b.y + dy * s };
}
