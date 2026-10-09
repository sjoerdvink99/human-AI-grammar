// Renders the camera frame with spatial overlays (planes, placed proxies, ghosts, tracked boxes).
// Used as the authoring view (P1/P2), the player_view (P3) and the sandbox preview (P4).
import { useRef, type ReactNode, type PointerEvent as RPE, type WheelEvent as RWE } from 'react';
import type { Plane, ProxyAsset } from '../../shared/types.ts';
import { svgDataUrl } from '../assets/svg.ts';
import { planePath } from '../tools/planes.ts';

export const VIEW_W = 640;

export interface SpriteSpec {
  key: string;
  asset: ProxyAsset;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity?: number;
  className?: string;
}

interface Props {
  frame: string;
  width: number;
  height: number;
  planes?: Plane[];
  highlightPlaneId?: string | null;
  dimPlanes?: boolean;
  sprites?: SpriteSpec[];
  onPointerDown?: (p: { x: number; y: number }, e: RPE<SVGSVGElement>) => void;
  onPointerMove?: (p: { x: number; y: number }, e: RPE<SVGSVGElement>) => void;
  onPointerUp?: (p: { x: number; y: number }, e: RPE<SVGSVGElement>) => void;
  onWheel?: (deltaY: number, e: RWE<SVGSVGElement>) => void;
  children?: (W: number, H: number) => ReactNode;
  cursor?: string;
}

const PLANE_COLORS = ['#ff6b6b', '#4ecdc4', '#ffd93d', '#6c5ce7', '#a8e6cf', '#ff8b94', '#74b9ff', '#fdcb6e', '#55efc4', '#e17055'];

export function SceneView(props: Props) {
  const W = VIEW_W;
  const H = Math.round((VIEW_W * props.height) / props.width);
  const ref = useRef<SVGSVGElement>(null);

  const toNorm = (e: RPE<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  return (
    <svg
      ref={ref}
      className="scene-view"
      viewBox={`0 0 ${W} ${H}`}
      style={{ cursor: props.cursor }}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        props.onPointerDown?.(toNorm(e), e);
      }}
      onPointerMove={(e) => props.onPointerMove?.(toNorm(e), e)}
      onPointerUp={(e) => props.onPointerUp?.(toNorm(e), e)}
      onWheel={(e) => props.onWheel?.(e.deltaY, e)}
    >
      <image href={props.frame} x={0} y={0} width={W} height={H} preserveAspectRatio="none" />
      {props.planes?.map((p, i) => {
        const hl = props.highlightPlaneId === p.id;
        const c = PLANE_COLORS[i % PLANE_COLORS.length];
        return (
          <g key={p.id} opacity={props.dimPlanes && !hl ? 0.35 : 1} pointerEvents="none">
            <path d={planePath(p, W, H)} fill={c} fillOpacity={hl ? 0.32 : 0.1} />
            <rect
              x={p.bbox.x * W} y={p.bbox.y * H} width={p.bbox.w * W} height={p.bbox.h * H}
              fill="none" stroke={hl ? '#ff00ff' : c} strokeWidth={hl ? 3 : 1.2} strokeDasharray={hl ? undefined : '5 4'}
            />
            <text x={p.bbox.x * W + 4} y={p.bbox.y * H + 14} className="plane-tag" fill={hl ? '#ff00ff' : c}>
              {p.id.replace('plane_', 'P')}
            </text>
          </g>
        );
      })}
      {props.sprites?.map((s) => {
        const size = s.scale * W;
        return (
          <image
            key={s.key}
            className={s.className}
            href={svgDataUrl(s.asset.svg)}
            x={s.x * W - size / 2}
            y={s.y * H - size / 2}
            width={size}
            height={size}
            opacity={s.opacity ?? 1}
            transform={`rotate(${s.rotation} ${s.x * W} ${s.y * H})`}
            pointerEvents="none"
          />
        );
      })}
      {props.children?.(W, H)}
    </svg>
  );
}
