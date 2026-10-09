import { useEffect, useRef } from 'react';
import type { Colormap, ScalarField } from '../types';
import { hexToRgb } from '../lib/color';

/** test_previews item: a sample scalar field rendered with a colormap. */
export function FieldCanvas({ field, colormap, size = 160 }: { field: ScalarField; colormap: Colormap; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    cv.width = field.width;
    cv.height = field.height;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(field.width, field.height);
    const lut = colormap.hex.map(hexToRgb);
    const n = lut.length - 1;
    for (let i = 0; i < field.values.length; i++) {
      const c = lut[Math.round(field.values[i] * n)];
      img.data[i * 4] = c[0] * 255;
      img.data[i * 4 + 1] = c[1] * 255;
      img.data[i * 4 + 2] = c[2] * 255;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [field, colormap]);
  const aspect = field.height / field.width;
  return <canvas ref={ref} className="field-canvas" style={{ width: size, height: size * aspect }} aria-label={field.name} />;
}
