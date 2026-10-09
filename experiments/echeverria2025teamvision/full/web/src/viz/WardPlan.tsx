import type { WardLayout } from '../../../server/types.ts';

/** Renders ward_layout_1 (floor plan) in metre coordinates; y axis points up. */
export function WardPlan({ layout, children, px = 50 }: { layout: WardLayout; children?: React.ReactNode; px?: number }) {
  const W = layout.width * px;
  const H = layout.height * px;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="viz">
      <g transform={`translate(0,${H}) scale(${px},${-px})`}>
        <rect x={0} y={0} width={layout.width} height={layout.height} fill="#f8f9fa" stroke="#adb5bd" strokeWidth={0.04} />
        {layout.image && <image href={layout.image} x={0} y={0} width={layout.width} height={layout.height} transform={`translate(0,${layout.height}) scale(1,-1)`} />}
        {layout.zones.map((z) => (
          <rect key={z.id} x={z.x} y={z.y} width={z.w} height={z.h}
            fill={z.task === 'primary' ? '#fff4e6' : z.task === 'secondary' ? '#e7f5ff' : '#f1f3f5'}
            stroke={z.task ? (z.task === 'primary' ? '#ffa94d' : '#74c0fc') : '#ced4da'} strokeWidth={0.04} />
        ))}
        {children}
      </g>
      {layout.zones.map((z) => (
        <text key={z.id} x={z.x * px + 4} y={H - (z.y + z.h) * px + 13} className="zone-label">{z.label}</text>
      ))}
    </svg>
  );
}
