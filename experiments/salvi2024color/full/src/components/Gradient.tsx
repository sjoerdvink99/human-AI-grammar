import { useEffect, useRef } from 'react';
import type { Colormap } from '../types';

/** Draws a colormap (array of hex samples) as a horizontal gradient strip. */
export function Gradient({ colormap, height = 40, className = '' }: { colormap: Colormap; height?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    cv.width = colormap.hex.length;
    cv.height = 1;
    colormap.hex.forEach((h, i) => {
      ctx.fillStyle = h;
      ctx.fillRect(i, 0, 1, 1);
    });
  }, [colormap]);
  return <canvas ref={ref} className={`gradient ${className}`} style={{ height }} />;
}
