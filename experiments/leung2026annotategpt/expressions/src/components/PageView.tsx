// Shows one page image with: pen strokes (P1 human generate), annotation clusters (P1 compose, P2 select),
// and AI highlights (P3 tool translate, P4/P5 human select).
import { useRef, useState } from 'react';
import type { Cluster, LocatedAnnotation, PageImage, Point, Stroke } from '../types';
import { pathLength } from '../ink/geometry';

export interface HighlightView { annotation: LocatedAnnotation; color: string }

interface Props {
  page: PageImage;
  strokes: Stroke[];
  clusters: Cluster[];
  clusterColors: Record<string, string>;
  highlights: HighlightView[];
  mode: 'pen' | 'select';
  selectedClusterId: string | null;
  activeAnnotationId: string | null;
  showDownRated: boolean;
  flash: boolean;
  onStroke: (points: Point[]) => void;
  onSelectCluster: (id: string) => void;
  onSelectHighlight: (id: string) => void;
}

const toPath = (pts: { x: number; y: number }[]) => pts.map((p, k) => `${k ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

export default function PageView(props: Props) {
  const { page, mode } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [current, setCurrent] = useState<Point[] | null>(null);
  const drawing = useRef<Point[] | null>(null);

  const toPage = (e: React.PointerEvent): Point => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y, t: performance.now() };
  };

  const hitTest = (p: Point): boolean => {
    for (const h of props.highlights) {
      if (h.annotation.rating === 'down' && !props.showDownRated) continue;
      for (const r of h.annotation.rects) {
        if (r.page === page.page && p.x >= r.x - 2 && p.x <= r.x + r.w + 2 && p.y >= r.y - 2 && p.y <= r.y + r.h + 2) {
          props.onSelectHighlight(h.annotation.id);
          return true;
        }
      }
    }
    for (const c of props.clusters) {
      const b = c.bbox;
      if (p.x >= b.x - 8 && p.x <= b.x + b.w + 8 && p.y >= b.y - 8 && p.y <= b.y + b.h + 8) {
        props.onSelectCluster(c.id);
        return true;
      }
    }
    return false;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = toPage(e);
    if (mode === 'select') {
      hitTest(p);
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drawing.current = [p];
    setCurrent([p]);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const events = 'getCoalescedEvents' in e.nativeEvent ? (e.nativeEvent as PointerEvent).getCoalescedEvents() : [];
    const pts = events.length ? events.map((ce) => toPage({ clientX: ce.clientX, clientY: ce.clientY } as React.PointerEvent)) : [toPage(e)];
    drawing.current = [...drawing.current, ...pts];
    setCurrent(drawing.current);
  };
  const onPointerUp = () => {
    const pts = drawing.current;
    drawing.current = null;
    setCurrent(null);
    if (!pts) return;
    // a tap in pen mode selects what is under it instead of drawing a dot
    if (pts.length < 3 || pathLength(pts) < 5) {
      hitTest(pts[0]);
      return;
    }
    props.onStroke(pts);
  };

  return (
    <div className={`page ${props.flash ? 'flash' : ''}`} data-page={page.page} style={{ aspectRatio: `${page.width} / ${page.height}` }}>
      <img src={page.src} alt={`Page ${page.page + 1}`} draggable={false} />
      <svg
        ref={svgRef}
        viewBox={`0 0 ${page.width} ${page.height}`}
        className={`overlay mode-${mode}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {/* highlights_1 / highlights_2 */}
        {props.highlights.map(({ annotation: a, color }) => {
          if (a.rating === 'down' && !props.showDownRated) return null;
          const active = a.id === props.activeAnnotationId;
          return a.rects
            .filter((r) => r.page === page.page)
            .map((r, k) => (
              <rect
                key={`${a.id}-${k}`}
                x={r.x - 2}
                y={r.y - 1}
                width={r.w + 4}
                height={r.h + 2}
                rx={3}
                fill={color}
                fillOpacity={a.rating === 'down' ? 0.08 : a.rating === 'up' ? 0.55 : 0.38}
                stroke={active ? '#222' : a.rating === 'down' ? color : 'none'}
                strokeDasharray={a.rating === 'down' ? '4 3' : undefined}
                strokeWidth={active ? 1.5 : 1}
                className="highlight"
              />
            ));
        })}
        {/* pen_strokes_1 */}
        {props.strokes.map((s) => (
          <path key={s.id} d={toPath(s.points)} className="ink" />
        ))}
        {current && <path d={toPath(current)} className="ink" />}
        {/* annotation_clusters_1 */}
        {props.clusters.map((c) => {
          const sel = c.id === props.selectedClusterId;
          const color = props.clusterColors[c.id];
          // badge sits in the right margin at the cluster's height, so it does not cover text
          const right = c.bbox.x + c.bbox.w;
          const bx = right < page.width - 60 ? page.width - 32 : Math.min(page.width - 14, right + 14);
          const by = Math.max(14, c.bbox.y + Math.min(c.bbox.h, 20) / 2);
          return (
            <g key={c.id} className={`cluster ${sel ? 'selected' : ''}`}>
              {bx > right + 20 && <line x1={right + 6} y1={by} x2={bx - 11} y2={by} className="badge-leader" />}
              <rect x={c.bbox.x - 8} y={c.bbox.y - 8} width={c.bbox.w + 16} height={c.bbox.h + 16} rx={6} className="cluster-box" />
              <g
                className="cluster-badge"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  props.onSelectCluster(c.id);
                }}
              >
                <title>What is this annotation for?</title>
                <circle cx={bx} cy={by} r={11} fill={color ?? '#fff'} />
                <text x={bx} y={by + 4.5} textAnchor="middle">{color ? '✓' : '?'}</text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
