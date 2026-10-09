import { useEffect, useMemo, useRef, useState } from 'react';
import { labToHex } from '../color/convert';
import { interpolator, sampleCurve } from '../color/curve';
import type { ControlPoint, Curve, Preference } from '../types';

interface Props {
  curve: Curve;
  preferences: Preference[];
  /** process 5 — human modify: called once the edit is finished (pointer released) */
  onModify: (curve: Curve, movedIndex: number | null) => void;
}

const W = 360;
const H = 220;
const PAD = 28;

type Drag = { index: number; chart: 'L' | 'ab' } | null;

/** Direct manipulation of the selected curve's control points (lightness profile + a*b* plane). */
export function CurveEditor({ curve, preferences, onModify }: Props) {
  // selected_curve_3: the human's working copy while dragging
  const [draft, setDraft] = useState<Curve>(curve);
  const [drag, setDrag] = useState<Drag>(null);
  const lRef = useRef<SVGSVGElement>(null);
  const abRef = useRef<SVGSVGElement>(null);
  useEffect(() => setDraft(curve), [curve]);

  const samples = useMemo(() => sampleCurve(draft, 120), [draft]);
  const isPinned = (p: ControlPoint) => preferences.some((q) => q.pinned && Math.abs(q.position - p.t) < 1e-6);

  // L chart scales
  const lx = (t: number) => PAD + t * (W - 2 * PAD);
  const ly = (L: number) => H - PAD - (L / 100) * (H - 2 * PAD);
  const lInv = (x: number, y: number) => ({
    t: (x - PAD) / (W - 2 * PAD),
    L: ((H - PAD - y) / (H - 2 * PAD)) * 100,
  });
  // a*b* chart scales
  const S = 110;
  const ax = (a: number) => H / 2 + (a / S) * (H / 2 - 10);
  const by = (b: number) => H / 2 - (b / S) * (H / 2 - 10);
  const abInv = (x: number, y: number) => ({
    a: ((x - H / 2) / (H / 2 - 10)) * S,
    b: (-(y - H / 2) / (H / 2 - 10)) * S,
  });

  const svgPoint = (svg: SVGSVGElement, e: React.PointerEvent) => {
    const r = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    return { x: ((e.clientX - r.left) / r.width) * vb.width, y: ((e.clientY - r.top) / r.height) * vb.height };
  };

  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const pts = draft.points.map((p) => ({ ...p }));
    const p = pts[drag.index];
    if (drag.chart === 'L') {
      const { x, y } = svgPoint(lRef.current!, e);
      const v = lInv(x, y);
      p.L = Math.min(100, Math.max(0, v.L));
      const interior = drag.index > 0 && drag.index < pts.length - 1;
      if (interior) p.t = Math.min(pts[drag.index + 1].t - 0.01, Math.max(pts[drag.index - 1].t + 0.01, v.t));
    } else {
      const { x, y } = svgPoint(abRef.current!, e);
      const v = abInv(x, y);
      p.a = v.a;
      p.b = v.b;
    }
    setDraft({ ...draft, points: pts });
  };
  const end = () => {
    if (drag) onModify(draft, drag.index);
    setDrag(null);
  };

  const addPoint = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = lInv(((e.clientX - r.left) / r.width) * W, 0).t;
    if (t <= 0 || t >= 1) return;
    const [L, a, b] = interpolator(draft)(t);
    const pts = [...draft.points, { t, L, a, b }].sort((p, q) => p.t - q.t);
    onModify({ ...draft, points: pts }, pts.findIndex((p) => p.t === t));
  };
  const removePoint = (i: number) => {
    if (draft.points.length <= 2) return;
    onModify({ ...draft, points: draft.points.filter((_, j) => j !== i) }, null);
  };

  const dot = (p: ControlPoint, i: number, chart: 'L' | 'ab', cx: number, cy: number) => (
    <circle
      key={i}
      cx={cx}
      cy={cy}
      r={drag?.index === i ? 8 : 6}
      fill={labToHex([p.L, p.a, p.b])}
      className={'cp' + (isPinned(p) ? ' pinned' : '')}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.altKey || e.button === 2) return removePoint(i);
        (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
        setDrag({ index: i, chart });
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <title>{`t=${p.t.toFixed(2)}  L*=${p.L.toFixed(1)} a*=${p.a.toFixed(1)} b*=${p.b.toFixed(1)}${isPinned(p) ? ' (pinned)' : ''}`}</title>
    </circle>
  );

  return (
    <div className="curve-editor">
      <figure>
        <svg ref={lRef} viewBox={`0 0 ${W} ${H}`} onPointerMove={move} onPointerUp={end} onDoubleClick={addPoint}>
          <rect x={PAD} y={PAD} width={W - 2 * PAD} height={H - 2 * PAD} className="plot-bg" />
          {[0, 25, 50, 75, 100].map((L) => (
            <g key={L}>
              <line x1={PAD} x2={W - PAD} y1={ly(L)} y2={ly(L)} className="grid" />
              <text x={PAD - 4} y={ly(L) + 4} textAnchor="end" className="tick">{L}</text>
            </g>
          ))}
          <polyline
            points={samples.map((l, i) => `${lx(i / (samples.length - 1))},${ly(l[0])}`).join(' ')}
            className="curve-line"
          />
          {draft.points.map((p, i) => dot(p, i, 'L', lx(p.t), ly(p.L)))}
          <text x={W / 2} y={H - 6} textAnchor="middle" className="tick">position t</text>
          <text x={10} y={PAD - 10} className="tick">L*</text>
        </svg>
        <figcaption>Lightness profile — drag points; double-click to add; Alt-click to remove</figcaption>
      </figure>
      <figure>
        <svg ref={abRef} viewBox={`0 0 ${H} ${H}`} onPointerMove={move} onPointerUp={end}>
          <rect x={0} y={0} width={H} height={H} className="plot-bg" />
          <line x1={H / 2} x2={H / 2} y1={0} y2={H} className="grid" />
          <line x1={0} x2={H} y1={H / 2} y2={H / 2} className="grid" />
          {samples.map((l, i) =>
            i === 0 ? null : (
              <line
                key={i}
                x1={ax(samples[i - 1][1])}
                y1={by(samples[i - 1][2])}
                x2={ax(l[1])}
                y2={by(l[2])}
                stroke={labToHex(l)}
                strokeWidth={4}
              />
            ),
          )}
          {draft.points.map((p, i) => dot(p, i, 'ab', ax(p.a), by(p.b)))}
          <text x={H - 4} y={H / 2 - 4} textAnchor="end" className="tick">+a*</text>
          <text x={H / 2 + 4} y={12} className="tick">+b*</text>
        </svg>
        <figcaption>Hue/chroma plane (a*, b*) — drag points</figcaption>
      </figure>
    </div>
  );
}
