// minimap_1 (P10 tool_1 compose): overview of all images with the current viewport.
import type { Point } from '../../shared/types';
import { THUMB } from '../analysis';
import { clusterColor } from '../colors';

const W = 180, H = 120;

export function Minimap(props: {
  world: { w: number; h: number };
  layout: Record<string, Point>;
  clusters: Record<string, number>;
  ids: string[];
  pan: Point;
  viewport: { w: number; h: number };
  showClusters: boolean;
  onNavigate: (worldPoint: Point) => void;
}) {
  const { world, layout, clusters, ids, pan, viewport, showClusters, onNavigate } = props;
  const pts = ids.map((id) => layout[id]);
  const view = { x0: -pan.x, y0: -pan.y, x1: -pan.x + viewport.w, y1: -pan.y + viewport.h };
  const x0 = Math.min(0, view.x0, ...pts.map((p) => p.x - THUMB)), x1 = Math.max(world.w, view.x1, ...pts.map((p) => p.x + THUMB));
  const y0 = Math.min(0, view.y0, ...pts.map((p) => p.y - THUMB)), y1 = Math.max(world.h, view.y1, ...pts.map((p) => p.y + THUMB));
  const k = Math.min(W / (x1 - x0), H / (y1 - y0));
  const tx = (x: number) => (x - x0) * k, ty = (y: number) => (y - y0) * k;

  return (
    <svg
      className="minimap" width={W} height={H} aria-label="Minimap"
      onPointerDown={(e) => {
        e.stopPropagation();
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
        onNavigate({ x: (e.clientX - r.left) / k + x0, y: (e.clientY - r.top) / k + y0 });
      }}
    >
      <rect width={W} height={H} fill="#fff" fillOpacity={0.9} />
      {ids.map((id) => (
        <rect key={id} x={tx(layout[id].x) - 3} y={ty(layout[id].y) - 3} width={6} height={6} rx={1}
          fill={showClusters ? clusterColor(clusters[id]) : '#555'} />
      ))}
      <rect x={tx(view.x0)} y={ty(view.y0)} width={(view.x1 - view.x0) * k} height={(view.y1 - view.y0) * k} fill="none" stroke="#222" strokeWidth={1.5} />
    </svg>
  );
}
