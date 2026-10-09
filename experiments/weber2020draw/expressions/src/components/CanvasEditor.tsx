import { useEffect, useRef } from 'react';
import type { Mask, PaintLayer } from '../state/types';

export type EditMode = 'mask' | 'paint' | 'view';

interface Props {
  base: ImageData;
  mask: Mask | null;
  showMask: boolean;
  paintLayer: PaintLayer | null;
  mode: EditMode;
  brushSize: number;
  erase: boolean;
  color: string;
  onMaskEdit?: (m: Mask) => void;
  onPaintEdit?: (p: PaintLayer) => void;
  onPickColor?: (hex: string) => void;
  caption?: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The main view. Shows an image with the paint layer and mask overlaid, and lets the
 * human edit the mask ([human modify] / initial mask) or the paint layer ([human generate])
 * directly on the medium. Alt-click in paint mode picks a colour from the image.
 */
export function CanvasEditor(props: Props) {
  const { base, mask, showMask, paintLayer, mode, brushSize, erase, color } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ last: [number, number] | null; mask: Mask | null; paint: PaintLayer | null }>({
    last: null,
    mask: null,
    paint: null,
  });

  const render = (m: Mask | null, p: PaintLayer | null) => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const out = new ImageData(new Uint8ClampedArray(base.data), base.width, base.height);
    const d = out.data;
    for (let px = 0; px < base.width * base.height; px++) {
      const i = px * 4;
      if (p) {
        const a = p.data[i + 3] / 255;
        if (a > 0) for (let k = 0; k < 3; k++) d[i + k] = p.data[i + k] * a + d[i + k] * (1 - a);
      }
      if (m && showMask && m.data[px]) {
        d[i] = d[i] * 0.45 + 255 * 0.55;
        d[i + 1] = d[i + 1] * 0.45 + 40 * 0.55;
        d[i + 2] = d[i + 2] * 0.45 + 90 * 0.55;
      }
    }
    ctx.putImageData(out, 0, 0);
  };

  useEffect(() => {
    render(mask, paintLayer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, mask, paintLayer, showMask]);

  const toImage = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * base.width, ((e.clientY - r.top) / r.height) * base.height];
  };

  const stamp = (x: number, y: number) => {
    const rad = brushSize / 2;
    const W = base.width, H = base.height;
    const [cr, cg, cb] = hexToRgb(color);
    const { mask: m, paint: p } = drawing.current;
    for (let yy = Math.floor(y - rad); yy <= Math.ceil(y + rad); yy++) {
      for (let xx = Math.floor(x - rad); xx <= Math.ceil(x + rad); xx++) {
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        if ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 > rad * rad) continue;
        const px = yy * W + xx;
        if (m) m.data[px] = erase ? 0 : 1;
        if (p) {
          const i = px * 4;
          if (erase) p.data[i + 3] = 0;
          else {
            p.data[i] = cr;
            p.data[i + 1] = cg;
            p.data[i + 2] = cb;
            p.data[i + 3] = 255;
          }
        }
      }
    }
  };

  const strokeTo = (pt: [number, number]) => {
    const last = drawing.current.last ?? pt;
    const dist = Math.hypot(pt[0] - last[0], pt[1] - last[1]);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, brushSize / 4)));
    for (let s = 1; s <= steps; s++) stamp(last[0] + ((pt[0] - last[0]) * s) / steps, last[1] + ((pt[1] - last[1]) * s) / steps);
    drawing.current.last = pt;
    render(drawing.current.mask ?? mask, drawing.current.paint ?? paintLayer);
  };

  const onDown = (e: React.PointerEvent) => {
    if (mode === 'view') return;
    const pt = toImage(e);
    if (mode === 'paint' && e.altKey && props.onPickColor) {
      const x = Math.floor(pt[0]), y = Math.floor(pt[1]);
      const i = (y * base.width + x) * 4;
      const hex = '#' + [0, 1, 2].map((k) => base.data[i + k].toString(16).padStart(2, '0')).join('');
      props.onPickColor(hex);
      return;
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    drawing.current = {
      last: null,
      mask: mode === 'mask' && mask ? { ...mask, data: new Uint8Array(mask.data) } : null,
      paint:
        mode === 'paint' && paintLayer
          ? new ImageData(new Uint8ClampedArray(paintLayer.data), paintLayer.width, paintLayer.height)
          : null,
    };
    strokeTo(pt);
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current.mask && !drawing.current.paint) return;
    strokeTo(toImage(e));
  };

  const onUp = () => {
    const { mask: m, paint: p } = drawing.current;
    if (m) props.onMaskEdit?.(m);
    if (p) props.onPaintEdit?.(p);
    drawing.current = { last: null, mask: null, paint: null };
  };

  return (
    <figure className="stage">
      <canvas
        ref={ref}
        width={base.width}
        height={base.height}
        className={`stage-canvas mode-${mode}`}
        style={{ aspectRatio: `${base.width} / ${base.height}` }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {props.caption && <figcaption>{props.caption}</figcaption>}
    </figure>
  );
}
