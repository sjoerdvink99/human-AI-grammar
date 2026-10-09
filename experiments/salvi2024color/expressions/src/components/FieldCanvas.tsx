import { useEffect, useRef } from 'react';
import type { RGB } from '../color/convert';
import { simulateCvd, type CvdType } from '../color/cvd';
import type { SampleField } from '../types';

/** Renders a scalar field through a colormap (optionally CVD-simulated). */
export function FieldCanvas({
  field,
  colors,
  cvd,
  width = 320,
}: {
  field: SampleField;
  colors: RGB[];
  cvd?: CvdType;
  width?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(field.width, field.height);
    const lut = colors.map((col) => (cvd ? simulateCvd(col, cvd) : col));
    field.values.forEach((v, i) => {
      const col = lut[Math.round(v * (lut.length - 1))];
      img.data[i * 4] = col[0] * 255;
      img.data[i * 4 + 1] = col[1] * 255;
      img.data[i * 4 + 2] = col[2] * 255;
      img.data[i * 4 + 3] = 255;
    });
    ctx.putImageData(img, 0, 0);
  }, [field, colors, cvd]);
  return (
    <canvas
      ref={ref}
      width={field.width}
      height={field.height}
      className="field"
      style={{ width, height: (width * field.height) / field.width }}
    />
  );
}
