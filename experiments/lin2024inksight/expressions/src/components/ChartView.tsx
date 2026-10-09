import { useMemo, useRef, useState } from 'react';
import { line as d3line, curveCatmullRom } from 'd3-shape';
import type { ChartSpec, Pt, Sketch } from '../types';
import { PALETTE, computeLayout } from '../tools/layout';

export const CHART_W = 680;
export const CHART_H = 420;

interface Props {
  spec: ChartSpec;
  sketches: Sketch[];
  /** sketch being processed right now (process 1) */
  activeSketch: Sketch | null;
  selectedSketchId: string | null;
  highlight: number[];
  mode: 'draw' | 'select';
  drawColor: string;
  onSketch: (points: Pt[]) => void;
  onSketchClick: (sketchId: string) => void;
}

const strokePath = d3line<Pt>()
  .x((p) => p.x)
  .y((p) => p.y)
  .curve(curveCatmullRom);

/** chart_1 (visual) rendered from chart_spec_1, with the sketch layer for [human select] */
export function ChartView(p: Props) {
  const { spec } = p;
  const L = useMemo(() => computeLayout(spec, CHART_W, CHART_H), [spec]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [drawing, setDrawing] = useState<Pt[] | null>(null);
  const hl = new Set(p.highlight);
  const color = (i: number) => (spec.color ? PALETTE[L.series.indexOf(L.seriesOf(spec.data[i])) % PALETTE.length] : PALETTE[0]);

  const toPlot = (e: React.PointerEvent): Pt => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = svg.getScreenCTM()!.inverse();
    const q = pt.matrixTransform(m);
    return { x: q.x - L.margin.left, y: q.y - L.margin.top };
  };

  const onDown = (e: React.PointerEvent) => {
    if (p.mode !== 'draw') return;
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrawing([toPlot(e)]);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawing) return;
    const q = toPlot(e);
    const last = drawing[drawing.length - 1];
    if (Math.hypot(q.x - last.x, q.y - last.y) > 2) setDrawing([...drawing, q]);
  };
  const onUp = () => {
    if (!drawing) return;
    const pts = drawing;
    setDrawing(null);
    p.onSketch(pts);
  };

  // series lines
  const lines =
    spec.mark === 'line'
      ? L.series.map((s, si) => {
          const ms = L.marks.filter((m) => L.seriesOf(spec.data[m.index]) === s);
          const d = d3line<{ cx: number; cy: number }>()
            .x((m) => m.cx)
            .y((m) => m.cy)(ms);
          return <path key={s || 'line'} d={d ?? ''} fill="none" stroke={PALETTE[si % PALETTE.length]} strokeWidth={2} />;
        })
      : null;

  const anyHl = hl.size > 0;
  const allSketches = [...p.sketches, ...(p.activeSketch && !p.sketches.some((s) => s.id === p.activeSketch!.id) ? [p.activeSketch] : [])];

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${CHART_W} ${CHART_H}`}
      className={`chart ${p.mode === 'draw' ? 'drawing' : ''}`}
      role="img"
      aria-label={spec.title}
    >
      <g transform={`translate(${L.margin.left},${L.margin.top})`}>
        {/* axes */}
        {L.yTicks.map((t) => (
          <g key={`y${t.label}`} transform={`translate(0,${t.pos})`}>
            <line x2={L.innerWidth} stroke="#e7e9ee" />
            <text x={-8} dy="0.32em" textAnchor="end" className="tick">
              {t.label}
            </text>
          </g>
        ))}
        <line y1={L.innerHeight} y2={L.innerHeight} x2={L.innerWidth} stroke="#9aa1ad" />
        {L.xTicks.map((t) => (
          <text key={`x${t.label}`} x={t.pos} y={L.innerHeight + 18} textAnchor="middle" className="tick">
            {t.label}
          </text>
        ))}
        <text x={L.innerWidth / 2} y={L.innerHeight + 40} textAnchor="middle" className="axis-title">
          {spec.x.title ?? spec.x.field}
        </text>
        <text transform={`translate(${-44},${L.innerHeight / 2}) rotate(-90)`} textAnchor="middle" className="axis-title">
          {spec.y.title ?? spec.y.field}
        </text>

        {/* marks */}
        {lines}
        {L.marks.map((m) => {
          const on = !anyHl || hl.has(m.index);
          if (spec.mark === 'bar')
            return (
              <rect
                key={m.index}
                x={m.x0}
                y={m.y0}
                width={m.x1 - m.x0}
                height={m.y1 - m.y0}
                fill={color(m.index)}
                opacity={on ? 1 : 0.3}
                stroke={anyHl && hl.has(m.index) ? '#111' : 'none'}
              />
            );
          return (
            <circle
              key={m.index}
              cx={m.cx}
              cy={m.cy}
              r={spec.mark === 'point' ? 4.5 : 3.5}
              fill={color(m.index)}
              opacity={on ? 0.9 : 0.2}
              stroke={anyHl && hl.has(m.index) ? '#111' : '#fff'}
              strokeWidth={anyHl && hl.has(m.index) ? 1.5 : 0.8}
            />
          );
        })}

        {/* legend */}
        {spec.color && (
          <g transform={`translate(${L.innerWidth + 16},0)`}>
            {L.series.map((s, i) => (
              <g key={s} transform={`translate(0,${i * 20})`}>
                <rect width={12} height={12} fill={PALETTE[i % PALETTE.length]} rx={2} />
                <text x={18} y={10} className="tick">
                  {s}
                </text>
              </g>
            ))}
          </g>
        )}

        {/* interaction surface for drawing */}
        <rect
          x={-L.margin.left}
          y={-L.margin.top}
          width={CHART_W}
          height={CHART_H}
          fill="transparent"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          style={{ pointerEvents: p.mode === 'draw' ? 'all' : 'none' }}
        />

        {/* sketches_n* */}
        {allSketches.map((s) => {
          const selected = s.id === p.selectedSketchId || s.id === p.activeSketch?.id;
          const faded = (p.selectedSketchId || p.activeSketch) && !selected;
          const d = s.points.length === 1 ? '' : strokePath(s.points) ?? '';
          return (
            <g
              key={s.id}
              className="sketch"
              opacity={faded ? 0.3 : 1}
              onClick={() => p.onSketchClick(s.id)}
              style={{ pointerEvents: p.mode === 'select' ? 'visibleStroke' : 'none', cursor: 'pointer' }}
            >
              {/* wide invisible hit area */}
              <path d={d} stroke="transparent" strokeWidth={14} fill="none" />
              <path d={d} stroke={s.color} strokeWidth={selected ? 4 : 3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              {s.points.length <= 3 && <circle cx={s.points[0].x} cy={s.points[0].y} r={7} fill={s.color} style={{ pointerEvents: 'all' }} />}
            </g>
          );
        })}
        {drawing && (
          <path d={strokePath(drawing) ?? ''} stroke={p.drawColor} strokeWidth={3} fill="none" strokeLinecap="round" />
        )}
      </g>
    </svg>
  );
}
