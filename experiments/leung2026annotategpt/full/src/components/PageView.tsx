// One rendered page with its overlays.
// Process 1 [human generate]: pen strokes are drawn here.
// Process 2 [human select]: tapping an annotation cluster.
// Process 4/5 [human select]: tapping a highlight.
import { useRef, useState, type ReactNode } from 'react';
import type { AnnotationCluster, Highlight, PageImage, PenStroke, StrokePoint } from '../types';
import { contains, expand } from '../tools/geometry';

export type Mode = 'pen' | 'select';

const S = 1000; // SVG units per page width

interface Props {
  image: PageImage;
  strokes: PenStroke[];
  clusters: AnnotationCluster[];
  highlights: Highlight[];
  mode: Mode;
  selectedClusterId: string | null;
  activeAnnotationId: string | null;
  flashId: string | null;
  onStroke: (s: PenStroke) => void;
  onSelectCluster: (id: string) => void;
  onSelectHighlight: (id: string) => void;
  onBackground: () => void;
  children?: ReactNode;
}

const toPath = (pts: StrokePoint[], aspect: number) =>
  pts.map((p, i) => `${i ? 'L' : 'M'}${(p.x * S).toFixed(1)} ${(p.y * S * aspect).toFixed(1)}`).join('');

export function PageView(props: Props) {
  const { image, mode } = props;
  const aspect = image.height / image.width;
  const svgRef = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<StrokePoint[] | null>(null);
  const liveRef = useRef<StrokePoint[] | null>(null);

  const pointAt = (e: { clientX: number; clientY: number; pressure: number }): StrokePoint => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, t: Date.now(), p: e.pressure || 0.5 };
  };

  /** Hit test in priority order: highlights, then clusters. */
  const hit = (x: number, y: number): (() => void) | null => {
    for (const h of props.highlights)
      for (const r of h.rects)
        if (r.page === image.page && contains(expand(r, 0.002, 0.003), x, y)) return () => props.onSelectHighlight(h.annotationId);
    for (const c of props.clusters)
      if (contains(expand(c.bbox, 0.012), x, y)) return () => props.onSelectCluster(c.id);
    return null;
  };

  const drawing = (e: React.PointerEvent) => e.pointerType === 'pen' || (mode === 'pen' && e.pointerType !== 'touch');

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = pointAt(e);
    if (!drawing(e)) {
      const action = hit(pt.x, pt.y);
      if (action) action(); else props.onBackground();
      return;
    }
    e.preventDefault();
    (e.target as Element).setPointerCapture(e.pointerId);
    liveRef.current = [pt];
    setLive([pt]);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!liveRef.current) return;
    const native = e.nativeEvent;
    const events = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
    const pts = (events.length ? events : [native]).map(pointAt);
    liveRef.current = [...liveRef.current, ...pts];
    setLive(liveRef.current);
  };

  const onPointerUp = () => {
    const pts = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (!pts) return;
    const first = pts[0], last = pts[pts.length - 1];
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    // A short tap with the pen on existing ink or a highlight selects it instead of leaving a dot.
    if (len < 0.004 && last.t - first.t < 300) {
      const action = hit(first.x, first.y);
      if (action) { action(); return; }
    }
    props.onStroke({ id: crypto.randomUUID().slice(0, 8), page: image.page, points: pts });
  };

  return (
    <div className="page" data-page={image.page} style={{ aspectRatio: `${image.width} / ${image.height}` }}>
      <img src={image.dataUrl} alt={`Page ${image.page + 1}`} draggable={false} />
      <svg
        ref={svgRef}
        className={`overlay mode-${mode}`}
        viewBox={`0 0 ${S} ${S * aspect}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {props.highlights.flatMap((h) =>
          h.rects
            .filter((r) => r.page === image.page)
            .map((r, i) => (
              <rect
                key={`${h.annotationId}_${i}`}
                className={`hl hl-${h.color} ${props.activeAnnotationId === h.annotationId ? 'active' : ''} ${props.flashId === h.annotationId ? 'flash' : ''}`}
                x={r.x * S} y={r.y * S * aspect} width={r.w * S} height={r.h * S * aspect} rx={3}
              />
            )),
        )}
        {props.clusters.map((c) => {
          const b = expand(c.bbox, 0.008);
          const selected = props.selectedClusterId === c.id;
          return (
            <g key={c.id} className={`cluster ${selected ? 'selected' : ''} ${c.purpose ? 'confirmed' : ''} ${props.flashId === c.id ? 'flash' : ''}`}>
              <rect x={b.x * S} y={b.y * S * aspect} width={b.w * S} height={b.h * S * aspect} rx={6} />
              {c.purpose && (
                <text x={(b.x + b.w) * S + 4} y={b.y * S * aspect + 12} className="cluster-badge">✓</text>
              )}
            </g>
          );
        })}
        {props.strokes.map((s) => (
          <path key={s.id} d={toPath(s.points, aspect)} className="ink" />
        ))}
        {live && <path d={toPath(live, aspect)} className="ink live" />}
      </svg>
      {props.children}
    </div>
  );
}
