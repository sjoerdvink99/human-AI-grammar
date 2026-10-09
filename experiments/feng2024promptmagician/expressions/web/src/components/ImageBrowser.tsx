// browser_1..4: the image map. Generated + retrieved images at image_layout positions, grouped by
// image_clusters with keyword_cluster_links as labels.
//  - Select mode brush  → selected_images (processes 1/3)
//  - Zoom mode brush    → exploration_region → browser_3 (process 4)
//  - filteredIds        → browser_2 (process 2)
//  - highlightIds       → browser_4 (process 5)
//  - click an image     → inspected_image (process 6)
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Cluster, ImageItem, Point } from '../../../shared/types';
import { svgUrl } from '../lib/api';
import { CLUSTER_COLORS } from '../lib/details';

export interface Region { x0: number; x1: number; y0: number; y1: number }

interface Props {
  items: ImageItem[];
  layout: Point[];
  clusters: Cluster[];
  selectedIds: Set<string>;
  filteredIds: Set<string> | null;
  highlightIds: Set<string> | null;
  /** image_ratings normalized to 0..1 within the round, drawn as a bar under each image */
  ratings: Record<string, number> | null;
  zoom: Region | null;
  mode: 'select' | 'zoom';
  onSelect: (ids: string[], additive: boolean) => void;
  onZoom: (r: Region | null) => void;
  onInspect: (id: string) => void;
  onKeywordClick: (k: string) => void;
}

const PAD = 36;

function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper: [number, number][] = [];
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function ImageBrowser(props: Props) {
  const { items, layout, clusters, selectedIds, filteredIds, highlightIds, zoom, mode } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number; additive: boolean } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const view = zoom ?? { x0: -0.02, x1: 1.02, y0: -0.02, y1: 1.02 };
  const sx = (x: number) => PAD + ((x - view.x0) / (view.x1 - view.x0)) * (size.w - 2 * PAD);
  const sy = (y: number) => PAD + ((y - view.y0) / (view.y1 - view.y0)) * (size.h - 2 * PAD);
  const inv = (px: number, py: number) => ({
    x: view.x0 + ((px - PAD) / (size.w - 2 * PAD)) * (view.x1 - view.x0),
    y: view.y0 + ((py - PAD) / (size.h - 2 * PAD)) * (view.y1 - view.y0),
  });
  const zoomFactor = zoom ? Math.min(2.2, Math.sqrt(1 / (view.x1 - view.x0))) : 1;
  const pos = useMemo(() => new Map(layout.map((p) => [p.id, p])), [layout]);
  const clusterOf = useMemo(() => {
    const m = new Map<string, number>();
    clusters.forEach((c) => c.imageIds.forEach((id) => m.set(id, c.id)));
    return m;
  }, [clusters]);

  const local = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('[data-image]') || (e.target as Element).closest('[data-kw]')) return;
    const p = local(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, additive: e.shiftKey });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = local(e);
    setDrag({ ...drag, x1: p.x, y1: p.y });
  };
  const onUp = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    const small = Math.abs(d.x1 - d.x0) < 6 && Math.abs(d.y1 - d.y0) < 6;
    const a = inv(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1));
    const b = inv(Math.max(d.x0, d.x1), Math.max(d.y0, d.y1));
    if (mode === 'zoom') {
      if (!small) props.onZoom({ x0: a.x, x1: b.x, y0: a.y, y1: b.y });
      return;
    }
    if (small) { if (!d.additive) props.onSelect([], false); return; }
    const ids = layout.filter((p) => p.x >= a.x && p.x <= b.x && p.y >= a.y && p.y <= b.y).map((p) => p.id);
    props.onSelect(ids, d.additive);
  };

  const visibleClusters = clusters.filter((c) => {
    const { x, y } = c.centroid;
    return x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1;
  });

  // Draw generated images last so they sit on top.
  const ordered = [...items].sort((a, b) => (a.source === b.source ? 0 : a.source === 'generated' ? 1 : -1));

  return (
    <div
      ref={ref}
      className={`browser mode-${mode}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      <svg width={size.w} height={size.h}>
        {clusters.map((c) => {
          const pts = c.imageIds.map((id) => pos.get(id)).filter(Boolean).map((p) => [sx(p!.x), sy(p!.y)] as [number, number]);
          const h = hull(pts);
          const color = CLUSTER_COLORS[c.id % CLUSTER_COLORS.length];
          return h.length >= 3 ? (
            <polygon key={c.id} points={h.map((p) => p.join(',')).join(' ')} fill={color} fillOpacity={0.08}
              stroke={color} strokeOpacity={0.5} strokeWidth={28} strokeLinejoin="round" />
          ) : null;
        })}
        {ordered.map((it) => {
          const p = pos.get(it.id);
          if (!p) return null;
          const s = (it.source === 'generated' ? 46 : 32) * zoomFactor;
          const x = sx(p.x) - s / 2;
          const y = sy(p.y) - s / 2;
          const dimmed = (filteredIds && !filteredIds.has(it.id)) || (highlightIds && !highlightIds.has(it.id));
          const sel = selectedIds.has(it.id);
          const color = CLUSTER_COLORS[(clusterOf.get(it.id) ?? 0) % CLUSTER_COLORS.length];
          const r = props.ratings?.[it.id];
          return (
            <g key={it.id} data-image opacity={dimmed ? 0.15 : 1} style={{ cursor: 'pointer' }}
              onClick={() => props.onInspect(it.id)}>
              <title>{`${it.source === 'generated' ? 'Generated' : 'DiffusionDB'} · cfg ${it.cfg}\n${it.prompt}`}</title>
              <rect x={x - 3} y={y - 3} width={s + 6} height={s + 6} rx={4}
                fill={it.source === 'generated' ? '#ff6b00' : '#fff'}
                stroke={sel ? '#111' : highlightIds?.has(it.id) ? '#e6007a' : color}
                strokeWidth={sel || highlightIds?.has(it.id) ? 3 : 1.5} />
              <image href={svgUrl(it.svg)} x={x} y={y} width={s} height={s} preserveAspectRatio="xMidYMid slice" />
              {r !== undefined && !dimmed && (
                <rect x={x} y={y + s - 4} width={s * Math.max(0.03, Math.min(1, r))} height={4} fill="#2a9d8f" />
              )}
            </g>
          );
        })}
        {visibleClusters.map((c) => {
          const color = CLUSTER_COLORS[c.id % CLUSTER_COLORS.length];
          const cx = sx(c.centroid.x);
          const cy = sy(c.centroid.y);
          return (
            <g key={'l' + c.id} transform={`translate(${cx},${cy})`}>
              {c.keywords.map((k, i) => (
                <g key={k} data-kw transform={`translate(0,${(i - (c.keywords.length - 1) / 2) * 18})`}
                  style={{ cursor: 'pointer' }} onClick={() => props.onKeywordClick(k)}>
                  <text textAnchor="middle" dy="0.35em" className="cluster-label-bg">{k}</text>
                  <text textAnchor="middle" dy="0.35em" className="cluster-label" fill={color}>{k}</text>
                </g>
              ))}
            </g>
          );
        })}
        {drag && (
          <rect className={mode === 'zoom' ? 'brush zoom' : 'brush'} x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)}
            width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} />
        )}
      </svg>
    </div>
  );
}
