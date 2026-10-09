import { useMemo } from 'react';
import type { Visual } from '../../shared/types.ts';
import { svgToDataUrl } from '../../shared/svg.ts';

export function visualSrc(v: Visual): string {
  return v.kind === 'svg' ? svgToDataUrl(v.svg) : v.dataUrl;
}

/** Renders a visual as an <img> (SVG via data URL, so scripts can never run). */
export function VisualImg({ visual, size, className, style }: { visual: Visual; size?: number; className?: string; style?: React.CSSProperties }) {
  const src = useMemo(() => visualSrc(visual), [visual]);
  return (
    <img
      src={src}
      className={className}
      draggable={false}
      style={{ width: size ?? '100%', height: size ?? 'auto', aspectRatio: '1 / 1', objectFit: 'contain', display: 'block', ...style }}
      alt={visual.label ?? 'image'}
    />
  );
}
