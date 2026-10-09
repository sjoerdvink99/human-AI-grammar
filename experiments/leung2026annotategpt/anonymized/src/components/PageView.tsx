// One page: r2 image + r5 ink (human generate) + r6 groups (select) + r17 AI overlays (tool translate).
import { useEffect, useRef, useState } from 'react';
import type { AIAnnotation, InkGroup, PageImage, Pt, Rect, Stroke } from '../types';
import { uid } from '../types';

export type Mode = 'pen' | 'highlighter' | 'select';

interface Props {
  page: PageImage;
  zoom: number;
  mode: Mode;
  strokes: Stroke[];
  groups: InkGroup[];
  ai: AIAnnotation[];
  showRejected: boolean;
  selectedGroupId?: string;
  selectedAIId?: string;
  flash?: Rect | null;
  onStroke: (s: Stroke) => void;
  onSelectGroup: (id: string) => void;
  onSelectAI: (id: string) => void;
}

const strokePath = (pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('');

export function PageView(p: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<Stroke | null>(null);

  useEffect(() => {
    const h = holder.current;
    if (!h) return;
    h.innerHTML = '';
    p.page.canvas.className = 'page-canvas';
    h.appendChild(p.page.canvas);
  }, [p.page]);

  const toPage = (e: React.PointerEvent): Pt => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * p.page.width, y: ((e.clientY - r.top) / r.height) * p.page.height };
  };

  const drawing = p.mode !== 'select';
  const onDown = (e: React.PointerEvent) => {
    if (!drawing || e.button !== 0) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const now = Date.now();
    setLive({ id: uid('s'), page: p.page.page, tool: p.mode as Stroke['tool'], points: [toPage(e)], t0: now, t1: now });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!live) return;
    const pt = toPage(e);
    const last = live.points[live.points.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 1.2) return;
    setLive({ ...live, points: [...live.points, pt] });
  };
  const onUp = () => {
    if (live && live.points.length > 1) p.onStroke({ ...live, t1: Date.now() });
    setLive(null);
  };

  const all = live ? [...p.strokes, live] : p.strokes;

  return (
    <div className="page" style={{ width: p.page.width * p.zoom, height: p.page.height * p.zoom }} data-page={p.page.page}>
      <div ref={holder} className="page-img" />
      <svg
        ref={svg}
        className={`page-svg mode-${p.mode}`}
        viewBox={`0 0 ${p.page.width} ${p.page.height}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {/* r17*: AI annotations rendered in the style of the source mark */}
        {p.ai
          .filter((a) => p.showRejected || a.status !== 'rejected')
          .map((a) => (
            <g
              key={a.id}
              className={`ai ai-${a.status} ${p.selectedAIId === a.id ? 'sel' : ''}`}
              onClick={(e) => {
                if (drawing) return;
                e.stopPropagation();
                p.onSelectAI(a.id);
              }}
            >
              <title>{a.reason}</title>
              {a.rects.map((r, k) => (
                <rect key={`hit${k}`} className="ai-hit" x={r.x - 2} y={r.y - 2} width={r.w + 4} height={r.h + 4} />
              ))}
              <AIMark a={a} />
            </g>
          ))}
        {/* r5*: ink */}
        {all.map((s) => (
          <path key={s.id} d={strokePath(s.points)} className={s.tool === 'highlighter' ? 'ink-hl' : 'ink-pen'} />
        ))}
        {/* r6*: groups, selectable in Select mode (r8) */}
        {p.groups.map((g) => (
          <rect
            key={g.id}
            className={`group ${p.selectedGroupId === g.id ? 'sel' : ''} ${g.purposeId ? 'has-purpose' : ''}`}
            x={g.bbox.x - 6}
            y={g.bbox.y - 6}
            width={g.bbox.w + 12}
            height={g.bbox.h + 12}
            rx={6}
            onClick={(e) => {
              if (drawing) return;
              e.stopPropagation();
              p.onSelectGroup(g.id);
            }}
          />
        ))}
        {p.flash && (
          <rect className="flash" x={p.flash.x - 10} y={p.flash.y - 10} width={p.flash.w + 20} height={p.flash.h + 20} rx={8} />
        )}
      </svg>
    </div>
  );
}

function AIMark({ a }: { a: AIAnnotation }) {
  const rs = a.rects;
  if (!rs.length) return null;
  switch (a.markType) {
    case 'underline':
      return <>{rs.map((r, k) => <line key={k} className="ai-line" x1={r.x} x2={r.x + r.w} y1={r.y + r.h + 1} y2={r.y + r.h + 1} />)}</>;
    case 'strikethrough':
      return <>{rs.map((r, k) => <line key={k} className="ai-line" x1={r.x} x2={r.x + r.w} y1={r.y + r.h / 2} y2={r.y + r.h / 2} />)}</>;
    case 'highlight':
      return <>{rs.map((r, k) => <rect key={k} className="ai-fill" x={r.x} y={r.y} width={r.w} height={r.h} />)}</>;
    case 'circle':
      return <>{rs.map((r, k) => <ellipse key={k} className="ai-line" cx={r.x + r.w / 2} cy={r.y + r.h / 2} rx={r.w / 2 + 8} ry={r.h / 2 + 5} />)}</>;
    case 'margin': {
      const x = Math.min(...rs.map((r) => r.x)) - 16;
      const y0 = Math.min(...rs.map((r) => r.y));
      const y1 = Math.max(...rs.map((r) => r.y + r.h));
      return <path className="ai-line" d={`M${x + 6},${y0} L${x},${y0} L${x},${y1} L${x + 6},${y1}`} />;
    }
    default:
      return <>{rs.map((r, k) => <rect key={k} className="ai-box" x={r.x - 2} y={r.y - 2} width={r.w + 4} height={r.h + 4} rx={3} />)}</>;
  }
}
