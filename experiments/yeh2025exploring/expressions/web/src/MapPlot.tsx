// plot (tool_2 translate) and the *_result_plot overlays (tool_2 compose).
// Clicking a point is process 1's [human select]; in "pick target" mode clicking anywhere is
// process 6's [human select] of an interpolation_target.
import { useEffect, useMemo, useRef, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom';
import { CLUSTER_COLORS, KIND_COLOR, type OutputRound, type Pos } from './types';

interface Props {
  dataset: string[];
  positions: Pos[];
  clusterIds: number[];
  categoryLabels: string[];
  filtered: Set<number> | null;
  selected: number | null;
  onSelect: (i: number) => void;
  pickTarget: boolean;
  target: Pos | null;
  onTarget: (p: Pos) => void;
  rounds: OutputRound[];
}

const PAD = 30;

export default function MapPlot(p: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [t, setT] = useState<ZoomTransform>(zoomIdentity);
  const [hover, setHover] = useState<{ x: number; y: number; text: string; sub?: string } | null>(null);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!svgRef.current) return;
    const z = zoom<SVGSVGElement, unknown>().scaleExtent([0.5, 30]).on('zoom', (e) => setT(e.transform));
    select(svgRef.current).call(z);
  }, []);

  const side = Math.min(size.w, size.h);
  const x = useMemo(() => scaleLinear().domain([-1.05, 1.05]).range([(size.w - side) / 2 + PAD, (size.w + side) / 2 - PAD]), [size, side]);
  const y = useMemo(() => scaleLinear().domain([-1.05, 1.05]).range([(size.h + side) / 2 - PAD, (size.h - side) / 2 + PAD]), [size, side]);
  const sx = (v: number) => t.applyX(x(v));
  const sy = (v: number) => t.applyY(y(v));

  const handleBackgroundClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!p.pickTarget) return;
    const rect = svgRef.current!.getBoundingClientRect();
    const [px, py] = t.invert([e.clientX - rect.left, e.clientY - rect.top]);
    p.onTarget([x.invert(px), y.invert(py)]);
  };

  const sel = p.selected !== null ? p.positions[p.selected] : null;
  const usedClusters = [...new Set(p.clusterIds)].sort((a, b) => a - b);

  return (
    <div className="map" ref={wrap}>
      <svg ref={svgRef} width={size.w} height={size.h} onClick={handleBackgroundClick}
        style={{ cursor: p.pickTarget ? 'crosshair' : 'grab' }}>
        <g>
          {p.positions.map((pos, i) => {
            const c = p.clusterIds.length ? CLUSTER_COLORS[p.clusterIds[i] % CLUSTER_COLORS.length] : '#5c7cfa';
            const dim = p.filtered && !p.filtered.has(i);
            return (
              <circle key={i} cx={sx(pos[0])} cy={sy(pos[1])} r={p.filtered?.has(i) ? 6 : 4.5}
                fill={c} fillOpacity={dim ? 0.12 : 0.8}
                stroke={p.filtered?.has(i) ? '#000' : 'none'} strokeWidth={1}
                onClick={(e) => { if (!p.pickTarget) { e.stopPropagation(); p.onSelect(i); } }}
                onMouseEnter={(e) => setHover({ x: e.clientX, y: e.clientY, text: p.dataset[i], sub: p.clusterIds.length ? p.categoryLabels[p.clusterIds[i]] : undefined })}
                onMouseLeave={() => setHover(null)}
                style={{ cursor: 'pointer' }} />
            );
          })}
          {/* result plot overlays: lines from source sentence + output markers */}
          {p.rounds.filter((r) => r.visible).map((r) => {
            const src = p.positions[r.sourceIndex];
            const col = KIND_COLOR[r.kind];
            return (
              <g key={r.id}>
                {r.kind === 'interpolation' ? (
                  <polyline fill="none" stroke={col} strokeOpacity={0.6} strokeWidth={1.5} strokeDasharray="4 3"
                    points={[src, ...r.items.map((it) => it.pos)].map((q) => `${sx(q[0])},${sy(q[1])}`).join(' ')} />
                ) : r.items.map((it, j) => (
                  <line key={j} x1={sx(src[0])} y1={sy(src[1])} x2={sx(it.pos[0])} y2={sy(it.pos[1])}
                    stroke={col} strokeOpacity={0.35} strokeDasharray="3 3" />
                ))}
                {r.items.map((it, j) => {
                  const cx = sx(it.pos[0]), cy = sy(it.pos[1]);
                  return (
                    <rect key={j} x={cx - 5} y={cy - 5} width={10} height={10} transform={`rotate(45 ${cx} ${cy})`}
                      fill={it.kept ? col : '#fff'} stroke={col} strokeWidth={2}
                      onMouseEnter={(e) => setHover({ x: e.clientX, y: e.clientY, text: it.text, sub: `${r.kind} output #${j + 1}` })}
                      onMouseLeave={() => setHover(null)} />
                  );
                })}
              </g>
            );
          })}
          {sel && <circle cx={sx(sel[0])} cy={sy(sel[1])} r={10} fill="none" stroke="#111" strokeWidth={2.5} pointerEvents="none" />}
          {p.target && (
            <g pointerEvents="none" stroke={KIND_COLOR.interpolation} strokeWidth={2}>
              <line x1={sx(p.target[0]) - 9} x2={sx(p.target[0]) + 9} y1={sy(p.target[1])} y2={sy(p.target[1])} />
              <line y1={sy(p.target[1]) - 9} y2={sy(p.target[1]) + 9} x1={sx(p.target[0])} x2={sx(p.target[0])} />
              <circle cx={sx(p.target[0])} cy={sy(p.target[1])} r={14} fill="none" strokeDasharray="3 3" />
            </g>
          )}
        </g>
      </svg>
      {usedClusters.length > 0 && p.categoryLabels.length > 0 && (
        <div className="legend">
          {usedClusters.map((c) => (
            <div key={c}><span className="swatch" style={{ background: CLUSTER_COLORS[c % CLUSTER_COLORS.length] }} />{p.categoryLabels[c]}</div>
          ))}
        </div>
      )}
      {p.pickTarget && <div className="map-hint">Click anywhere on the map to choose an interpolation target</div>}
      {hover && (
        <div className="tooltip" style={{ left: hover.x + 12, top: hover.y + 12 }}>
          {hover.sub && <div className="muted">{hover.sub}</div>}
          {hover.text}
        </div>
      )}
    </div>
  );
}
