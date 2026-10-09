// r1 — artifact visual: the chart rendered from r2. Hosts the human select step that produces
// r3 (brush), and shows r10* anchors + r11* annotations, which can be selected (r20) and dragged.
import { useMemo, useRef, useState } from 'react';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { line as d3line } from 'd3-shape';
import type { Anchor, Annotation, Brush, ChartSpec, Suggestion } from '../../../shared/types';
import { dataExtent, formatNum, formatX, seriesOf, xOf, yOf } from '../../../shared/tools';

export const PALETTE = ['#2f6db5', '#d17a22', '#2e9158', '#b5487a', '#7a5cc4', '#8a6d3b'];
const W = 860;
const H = 440;
const M = { l: 58, r: 120, t: 18, b: 38 };

interface Props {
  spec: ChartSpec;
  brush: Brush | null;
  annotations: Annotation[];
  anchors: Anchor[];
  suggestions: Suggestion[];
  selectedAnnotationId: string | null;
  busy: boolean;
  onBrush: (b: Brush) => void;
  onSelectAnnotation: (id: string | null) => void;
  onMoveAnchor: (anchorId: string, x: number, y: number) => void;
  onMoveLabel: (annotationId: string, dx: number, dy: number) => void;
}

type Drag =
  | { kind: 'brush'; px0: number; py0: number; px1: number; py1: number }
  | { kind: 'anchor'; anchorId: string }
  | { kind: 'label'; annotationId: string; startX: number; startY: number; dx0: number; dy0: number };

export function wrap(text: string, max = 34): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

export default function ChartView(p: Props) {
  const { spec } = p;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const { x, y, series } = useMemo(() => {
    const ext = dataExtent(spec);
    const pad = (ext.y1 - ext.y0) * 0.08 || 1;
    // Both scales are used with numeric x (ms since epoch for temporal data).
    const x = (spec.xType === 'temporal'
      ? scaleUtc().domain([ext.x0, ext.x1]).range([M.l, W - M.r])
      : scaleLinear().domain([ext.x0, ext.x1]).range([M.l, W - M.r])) as unknown as {
      (v: number): number; invert(px: number): Date | number; ticks(n: number): (Date | number)[];
    };
    const y = scaleLinear().domain([ext.y0 - pad, ext.y1 + pad]).nice().range([H - M.b, M.t]);
    const groups = new Map<string | null, { x: number; y: number }[]>();
    for (const r of spec.rows) {
      const s = seriesOf(r, spec);
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s)!.push({ x: xOf(r, spec), y: yOf(r, spec) });
    }
    for (const g of groups.values()) g.sort((a, b) => a.x - b.x);
    return { x, y, series: [...groups.entries()] };
  }, [spec]);

  const colorOf = (s: string | null) => PALETTE[Math.max(0, series.findIndex(([k]) => k === s)) % PALETTE.length];
  const path = d3line<{ x: number; y: number }>().x((d) => x(d.x)).y((d) => y(d.y));

  const toSvg = (e: React.PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const r = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { px: Math.min(W - M.r, Math.max(M.l, r.x)), py: Math.min(H - M.b, Math.max(M.t, r.y)), rx: r.x, ry: r.y };
  };

  const onDown = (e: React.PointerEvent) => {
    if (p.busy) return;
    const { px, py } = toSvg(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrag({ kind: 'brush', px0: px, py0: py, px1: px, py1: py });
    p.onSelectAnnotation(null);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const { px, py, rx, ry } = toSvg(e);
    if (drag.kind === 'brush') setDrag({ ...drag, px1: px, py1: py });
    else if (drag.kind === 'anchor') p.onMoveAnchor(drag.anchorId, x.invert(px).valueOf(), y.invert(py));
    else p.onMoveLabel(drag.annotationId, drag.dx0 + rx - drag.startX, drag.dy0 + ry - drag.startY);
  };
  const onUp = () => {
    if (drag?.kind === 'brush') {
      const { px0, px1, py0, py1 } = drag;
      const wide = Math.abs(px1 - px0) >= 4;
      const tall = Math.abs(py1 - py0) >= 4;
      const [yd0, yd1] = y.domain();
      const b: Brush = wide
        ? {
            x0: x.invert(Math.min(px0, px1)).valueOf(), x1: x.invert(Math.max(px0, px1)).valueOf(),
            y0: tall ? y.invert(Math.max(py0, py1)) : yd0, y1: tall ? y.invert(Math.min(py0, py1)) : yd1,
          }
        : { x0: x.invert(px0).valueOf(), x1: x.invert(px0).valueOf(), y0: yd0, y1: yd1 };
      p.onBrush(b);
    }
    setDrag(null);
  };

  const anchorById = new Map(p.anchors.map((a) => [a.id, a]));

  // Label layout: dragged labels stay where the human put them; others are pushed apart vertically.
  const offsets = new Map<string, { dx: number; dy: number }>();
  {
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const hit = (r: { x: number; y: number; w: number; h: number }) =>
      placed.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
    const ordered = [...p.annotations].sort((a, b) => Number(!!b.moved) - Number(!!a.moved));
    for (const a of ordered) {
      const an = anchorById.get(a.anchorId);
      if (!an) continue;
      const { w, h } = labelSize(wrap(a.text));
      const ax = x(an.x);
      const ay = y(an.y);
      let dx = a.dx;
      let dy = a.dy;
      if (!a.moved) {
        if (ax + dx + w > W - 4) dx = -w - 16; // keep inside the chart on the right
        if (ax + dx < 4) dx = 16;
        const tries = [0];
        for (let k = 1; k < 40; k++) tries.push(k * 8, -k * 8);
        for (const t of tries) {
          const ly = Math.min(H - h / 2 - 2, Math.max(h / 2 + 2, ay + a.dy + t));
          if (!hit({ x: ax + dx, y: ly - h / 2, w, h })) { dy = ly - ay; break; }
        }
      }
      placed.push({ x: ax + dx, y: ay + dy - h / 2, w, h });
      offsets.set(a.id, { dx, dy });
    }
  }
  const brushRect = drag?.kind === 'brush'
    ? { x: Math.min(drag.px0, drag.px1), y: Math.min(drag.py0, drag.py1), w: Math.abs(drag.px1 - drag.px0), h: Math.abs(drag.py1 - drag.py0) }
    : p.brush
      ? { x: x(p.brush.x0), y: y(p.brush.y1), w: Math.max(2, x(p.brush.x1) - x(p.brush.x0)), h: y(p.brush.y0) - y(p.brush.y1) }
      : null;

  return (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="chart" onPointerMove={onMove} onPointerUp={onUp}>
      {/* axes */}
      {y.ticks(6).map((t) => (
        <g key={`y${t}`}>
          <line x1={M.l} x2={W - M.r} y1={y(t)} y2={y(t)} className="grid" />
          <text x={M.l - 8} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">{formatNum(t)}</text>
        </g>
      ))}
      {x.ticks(7).map((t: Date | number) => (
        <text key={`x${t.valueOf()}`} x={x(t.valueOf())} y={H - M.b + 18} className="tick" textAnchor="middle">
          {formatX(t.valueOf(), spec)}
        </text>
      ))}
      <text x={M.l} y={M.t - 4} className="axis-title">{spec.yField}</text>

      {/* suggested ranges (r16, checked) */}
      {p.suggestions.map((s) => (
        <rect key={s.id} className="suggest-band" x={x(s.range.x0) - 2} width={Math.max(4, x(s.range.x1) - x(s.range.x0) + 4)} y={M.t} height={H - M.t - M.b} />
      ))}

      {/* series */}
      {series.map(([s, pts]) => (
        <g key={String(s)}>
          <path d={path(pts) ?? ''} fill="none" stroke={colorOf(s)} strokeWidth={1.8} />
          {s !== null && (
            <text x={x(pts[pts.length - 1].x) + 6} y={y(pts[pts.length - 1].y)} className="series-label" fill={colorOf(s)} dominantBaseline="middle">{s}</text>
          )}
        </g>
      ))}

      {/* brush overlay (human select -> r3) */}
      <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} className={`overlay${p.busy ? ' busy' : ''}`} onPointerDown={onDown} />
      {brushRect && <rect {...{ x: brushRect.x, y: brushRect.y, width: brushRect.w, height: brushRect.h }} className="brush" pointerEvents="none" />}

      {/* suggested annotations as ghosts */}
      {p.suggestions.map((s) => (
        <g key={`g${s.id}`} pointerEvents="none">
          <circle cx={x(s.anchor.x)} cy={y(s.anchor.y)} r={4} className="ghost-dot" />
          <Label x={x(s.anchor.x) + 12} y={y(s.anchor.y) - 34} lines={wrap(s.text)} ghost />
        </g>
      ))}

      {/* annotations r11 with anchors r10 */}
      {p.annotations.map((a) => {
        const an = anchorById.get(a.anchorId);
        if (!an) return null;
        const ax = x(an.x);
        const ay = y(an.y);
        const off = offsets.get(a.id) ?? { dx: a.dx, dy: a.dy };
        const lx = ax + off.dx;
        const ly = ay + off.dy;
        const sel = a.id === p.selectedAnnotationId;
        return (
          <g key={a.id} className={`annotation${sel ? ' selected' : ''}`}>
            <line x1={ax} y1={ay} x2={lx} y2={ly} className="connector" />
            <g
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture(e.pointerId);
                const { rx, ry } = toSvg(e);
                p.onSelectAnnotation(a.id);
                setDrag({ kind: 'label', annotationId: a.id, startX: rx, startY: ry, dx0: off.dx, dy0: off.dy });
              }}
            >
              <Label x={lx} y={ly} lines={wrap(a.text)} selected={sel} />
            </g>
            <circle
              cx={ax} cy={ay} r={sel ? 7 : 5} className="anchor" fill={colorOf(an.series)}
              onPointerDown={(e) => {
                e.stopPropagation();
                (e.target as Element).setPointerCapture(e.pointerId);
                p.onSelectAnnotation(a.id);
                setDrag({ kind: 'anchor', anchorId: an.id });
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}

const LH = 14;
function labelSize(lines: string[]) {
  return { w: Math.max(...lines.map((l) => l.length)) * 6.1 + 12, h: lines.length * LH + 8 };
}

function Label({ x, y, lines, selected, ghost }: { x: number; y: number; lines: string[]; selected?: boolean; ghost?: boolean }) {
  const lh = LH;
  const { w, h } = labelSize(lines);
  return (
    <g className={`label${selected ? ' selected' : ''}${ghost ? ' ghost' : ''}`}>
      <rect x={x} y={y - h / 2} width={w} height={h} rx={4} />
      {lines.map((l, i) => (
        <text key={i} x={x + 6} y={y - h / 2 + 4 + lh * (i + 0.75)}>{l}</text>
      ))}
    </g>
  );
}
