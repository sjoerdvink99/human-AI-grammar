// tool_5 [translate]: renders a Design with Vega-Lite and overlays annotations (with draggable text on the active artboard).
import { useEffect, useMemo, useRef, useState } from 'react';
import embed from 'vega-embed';
import type { View } from 'vega';
import type { Annotation, Dataset, Design } from '../types';
import { toVegaLite } from './toVegaLite';
import { anchorValue } from './dataUtils';

interface Props {
  design: Design;
  data: Dataset;
  scale?: number;
  interactive?: boolean;
  onAnnotationMove?: (id: string, dx: number, dy: number) => void;
}

interface Placed {
  a: Annotation;
  ax: number;
  ay: number;
}

export function ChartView({ design, data, scale = 1, interactive = false, onAnnotationMove }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const spec = useMemo(() => toVegaLite(design, data), [design, data]);

  useEffect(() => {
    let view: View | null = null;
    let cancelled = false;
    if (!ref.current) return;
    embed(ref.current, spec, { actions: false, renderer: 'svg' })
      .then((res) => {
        if (cancelled) {
          res.finalize();
          return;
        }
        view = res.view;
        setError(null);
        setPlaced(placeAnnotations(res.view, design, data));
      })
      .catch((e) => setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      view?.finalize();
    };
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="chart-scale" style={{ width: design.width * scale, height: design.height * scale }}>
      <div style={{ width: design.width, height: design.height, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }}>
        <div ref={ref} />
        {error && <div className="chart-error">Render error: {error}</div>}
        <svg className="annotation-layer" width={design.width} height={design.height}>
          {placed.map(({ a, ax, ay }) => {
            const dx = drag?.id === a.id ? drag.dx : a.dx;
            const dy = drag?.id === a.id ? drag.dy : a.dy;
            // keep the text inside the chart bounds (clamped, not stored)
            const tw = a.text.length * a.fontSize * 0.55;
            const anchor = dx < -20 ? 'end' : dx > 20 ? 'start' : 'middle';
            const left = anchor === 'start' ? 0 : anchor === 'end' ? tw : tw / 2;
            const tx = Math.max(left + 2, Math.min(design.width - (tw - left) - 2, ax + dx));
            const ty = Math.max(a.fontSize + 2, Math.min(design.height - 4, ay + dy));
            return (
              <g key={a.id}>
                {a.connector && <line x1={ax} y1={ay} x2={tx} y2={ty + (dy < 0 ? 4 : -a.fontSize)} stroke="#555" strokeWidth={1} />}
                <circle cx={ax} cy={ay} r={3} fill="#333" />
                <text
                  x={tx}
                  y={ty}
                  fontSize={a.fontSize}
                  textAnchor={anchor}
                  className={interactive ? 'ann-text draggable' : 'ann-text'}
                  onPointerDown={
                    interactive
                      ? (e) => {
                          (e.target as Element).setPointerCapture(e.pointerId);
                          setDrag({ id: a.id, dx: a.dx, dy: a.dy, sx: e.clientX, sy: e.clientY, ox: a.dx, oy: a.dy });
                        }
                      : undefined
                  }
                  onPointerMove={
                    interactive && drag?.id === a.id
                      ? (e) => setDrag({ ...drag, dx: drag.ox + (e.clientX - drag.sx) / scale, dy: drag.oy + (e.clientY - drag.sy) / scale })
                      : undefined
                  }
                  onPointerUp={
                    interactive && drag?.id === a.id
                      ? () => {
                          const moved = Math.abs(drag.dx - drag.ox) + Math.abs(drag.dy - drag.oy) > 2;
                          setDrag(null);
                          if (moved) onAnnotationMove?.(a.id, drag.dx, drag.dy);
                        }
                      : undefined
                  }
                >
                  {a.text}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function placeAnnotations(view: View, d: Design, data: Dataset): Placed[] {
  const out: Placed[] = [];
  let origin: [number, number];
  let xs: any, ys: any;
  try {
    origin = view.origin() as [number, number];
    xs = view.scale('x');
    ys = view.scale('y');
  } catch {
    return out;
  }
  if (!xs || !ys) return out;
  const catScale = d.transposed ? ys : xs;
  const measScale = d.transposed ? xs : ys;
  for (const a of d.annotations) {
    if (!a.visible) continue;
    const catVal = d.x.type === 'temporal' ? new Date(a.x) : d.x.type === 'quantitative' ? Number(a.x) : a.x;
    let c = catScale(catVal);
    if (c === undefined || Number.isNaN(c)) continue; // anchor filtered out
    if (catScale.bandwidth) c += catScale.bandwidth() / 2;
    const m = measScale(anchorValue(d, data, a.x));
    const [px, py] = d.transposed ? [m, c] : [c, m];
    out.push({ a, ax: origin[0] + px, ay: origin[1] + py });
  }
  return out;
}
