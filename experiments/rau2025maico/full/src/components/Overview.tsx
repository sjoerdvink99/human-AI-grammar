import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as d3 from 'd3';
import { Glyph, type GlyphData } from './Glyph.tsx';
import type { GlyphType } from '../store.ts';

export interface OverviewPoint {
  id: string;
  x: number; // layout coordinates in [0, 1]
  y: number;
  color: string;
  size: number;
  glyph: GlyphData;
  tooltip: string;
}

export interface Hull {
  key: number;
  color: string;
  ids: string[];
  selected: boolean;
  label: string;
}

interface Props {
  points: OverviewPoint[];
  glyphType: GlyphType;
  selected: Set<string>;
  marked: Set<string>;
  onSelect: (ids: string[], additive: boolean) => void;
  links?: { source: string; target: string; shared: string[] }[];
  hulls?: Hull[];
  onHullClick?: (key: number, additive: boolean) => void;
  legend?: ReactNode;
  height?: number;
}

/**
 * overview / polyphonic_overview / cluster_view: similarity layout drawn with glyphs.
 * Drag to brush-select (Shift adds), click a glyph to select it, wheel to zoom, Alt+drag to pan,
 * double-click to reset the zoom.
 */
export function Overview({ points, glyphType, selected, marked, onSelect, links, hulls, onHullClick, legend, height = 560 }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [t, setT] = useState({ k: 1, x: 0, y: 0 });
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const [hover, setHover] = useState<OverviewPoint | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const pad = 40;
  const sx = (v: number) => (pad + v * (width - 2 * pad)) * t.k + t.x;
  const sy = (v: number) => (pad + v * (height - 2 * pad)) * t.k + t.y;
  const pos = useMemo(() => new Map(points.map((p) => [p.id, p])), [points]);

  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const { x, y } = local(e);
    const k = Math.min(12, Math.max(0.5, t.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setT({ k, x: x - ((x - t.x) * k) / t.k, y: y - ((y - t.y) * k) / t.k });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-point],[data-hull]')) return;
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    const { x, y } = local(e);
    if (e.altKey) setPan({ x, y, tx: t.x, ty: t.y });
    else setBrush({ x0: x, y0: y, x1: x, y1: y });
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const { x, y } = local(e);
    if (pan) setT({ ...t, x: pan.tx + x - pan.x, y: pan.ty + y - pan.y });
    else if (brush) setBrush({ ...brush, x1: x, y1: y });
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pan) setPan(null);
    if (brush) {
      const [x0, x1] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
      const [y0, y1] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
      if (x1 - x0 < 3 && y1 - y0 < 3) {
        if (!e.shiftKey) onSelect([], false);
      } else {
        const ids = points.filter((p) => sx(p.x) >= x0 && sx(p.x) <= x1 && sy(p.y) >= y0 && sy(p.y) <= y1).map((p) => p.id);
        onSelect(ids, e.shiftKey);
      }
      setBrush(null);
    }
  };

  // Links: for the hovered glyph, or for the selection when it is small.
  const focus = hover ? new Set([hover.id]) : selected.size > 0 && selected.size <= 12 ? selected : new Set<string>();
  const shownLinks = links && focus.size ? links.filter((l) => focus.has(l.source) || focus.has(l.target)).slice(0, 400) : [];

  // Draw selected/marked on top
  const ordered = [...points].sort((a, b) => Number(selected.has(a.id)) - Number(selected.has(b.id)));
  const anySelected = selected.size > 0;

  return (
    <div className="overview" ref={wrap}>
      <svg
        width={width}
        height={height}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={() => setT({ k: 1, x: 0, y: 0 })}
        style={{ cursor: pan ? 'grabbing' : 'crosshair' }}
      >
        <rect width={width} height={height} fill="#fff" />
        {hulls?.map((h) => {
          const pts = h.ids.map((id) => pos.get(id)).filter(Boolean).map((p) => [sx(p!.x), sy(p!.y)] as [number, number]);
          if (!pts.length) return null;
          const hull = pts.length >= 3 ? d3.polygonHull(pts) : null;
          const cx = d3.mean(pts, (p) => p[0])!;
          const cy = d3.mean(pts, (p) => p[1])!;
          const path = hull ? `M${hull.map((p) => p.join(',')).join('L')}Z` : null;
          return (
            <g key={h.key} data-hull onClick={(e) => onHullClick?.(h.key, e.shiftKey)} style={{ cursor: 'pointer' }}>
              {path ? (
                <path d={path} fill={h.color} fillOpacity={h.selected ? 0.28 : 0.1} stroke={h.color} strokeWidth={h.selected ? 3 : 1.5} strokeLinejoin="round" style={{ strokeWidth: h.selected ? 26 : 22, strokeOpacity: h.selected ? 0.35 : 0.15 }} />
              ) : (
                pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={14} fill={h.color} fillOpacity={h.selected ? 0.35 : 0.15} />)
              )}
              <text x={cx} y={cy} textAnchor="middle" fontSize={13} fontWeight={700} fill={h.color} style={{ pointerEvents: 'none' }}>
                {h.label}
              </text>
            </g>
          );
        })}
        {shownLinks.map((l, i) => {
          const a = pos.get(l.source);
          const b = pos.get(l.target);
          if (!a || !b) return null;
          return <line key={i} x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} stroke="#888" strokeOpacity={0.5} strokeWidth={l.shared.length} />;
        })}
        {ordered.map((p) => (
          <g
            key={p.id}
            data-point
            transform={`translate(${sx(p.x)},${sy(p.y)})`}
            onPointerEnter={() => setHover(p)}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => onSelect([p.id], e.shiftKey || e.metaKey)}
            style={{ cursor: 'pointer' }}
          >
            <Glyph type={glyphType} data={p.glyph} color={p.color} size={p.size} selected={selected.has(p.id)} marked={marked.has(p.id)} dimmed={anySelected && !selected.has(p.id)} />
          </g>
        ))}
        {brush && (
          <rect
            x={Math.min(brush.x0, brush.x1)}
            y={Math.min(brush.y0, brush.y1)}
            width={Math.abs(brush.x1 - brush.x0)}
            height={Math.abs(brush.y1 - brush.y0)}
            fill="#4e79a7"
            fillOpacity={0.1}
            stroke="#4e79a7"
            strokeDasharray="4 3"
          />
        )}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: Math.min(width - 220, sx(hover.x) + 16), top: sy(hover.y) + 12 }}>
          {hover.tooltip.split('\n').map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
      {points.length === 0 && <div className="empty-overlay">No samples to show.</div>}
      {legend && <div className="legend">{legend}</div>}
      <div className="hint">Drag: brush · Shift: add · Wheel: zoom · Alt+drag: pan · Double-click: reset</div>
    </div>
  );
}
