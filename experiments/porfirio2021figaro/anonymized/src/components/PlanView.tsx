import type { ReactNode, MouseEvent } from 'react';
import type { FloorPlan } from '../../shared/types';

/** Shows r2 (rendered plan image) with an SVG overlay in r1's coordinate space. */
export default function PlanView({ plan, image, children, onClick, className }: {
  plan: FloorPlan;
  image: string;
  children?: ReactNode;
  onClick?: (x: number, y: number, e: MouseEvent<SVGSVGElement>) => void;
  className?: string;
}) {
  const handle = (e: MouseEvent<SVGSVGElement>) => {
    if (!onClick) return;
    const svg = e.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    onClick(p.x, p.y, e);
  };
  return (
    <div className={`plan ${className ?? ''}`} style={{ aspectRatio: `${plan.width} / ${plan.height}` }}>
      <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`} alt={`Floor plan: ${plan.name}`} />
      <svg viewBox={`0 0 ${plan.width} ${plan.height}`} onClick={handle} className={onClick ? 'clickable' : ''}>
        {children}
      </svg>
    </div>
  );
}

export const CATEGORY_COLOR: Record<string, string> = {
  welcome: '#2f7d5b',
  exhibit: '#3a63b8',
  directions: '#c07a12',
  safety: '#c0392b',
  ambient: '#7d5ba6',
};

const ROOM_PALETTE = ['#4c78a8', '#f58518', '#54a24b', '#e45756', '#72b7b2', '#b279a2', '#9d755d'];
export const roomColor = (plan: FloorPlan, room: string) => {
  const i = plan.rooms.findIndex((r) => r.name === room);
  return i < 0 ? '#888' : ROOM_PALETTE[i % ROOM_PALETTE.length];
};
