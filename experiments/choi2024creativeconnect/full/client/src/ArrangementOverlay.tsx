import type { Box } from '../../shared/types.ts';

const COLORS = ['#e4572e', '#17bebb', '#ffc914', '#76b041', '#8f5ff0', '#2e86ab'];

/** Draws normalized bounding boxes (arrangement, layout variants, placed objects) over a container. */
export function ArrangementOverlay({ boxes, labels }: { boxes: (Box & { sourceLabel?: string; label?: string })[]; labels?: boolean }) {
  return (
    <svg className="overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
      {boxes.map((b, i) => (
        <g key={i}>
          <rect
            x={b.x * 100}
            y={b.y * 100}
            width={b.w * 100}
            height={b.h * 100}
            fill={COLORS[i % COLORS.length]}
            fillOpacity={0.18}
            stroke={COLORS[i % COLORS.length]}
            strokeWidth={0.8}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
      {labels !== false &&
        boxes.map((b, i) => (
          <text key={`t${i}`} x={b.x * 100 + 1} y={b.y * 100 + 5} fontSize={4.5} fill="#111" className="overlay-label">
            {b.label ?? b.sourceLabel ?? ''}
          </text>
        ))}
    </svg>
  );
}
