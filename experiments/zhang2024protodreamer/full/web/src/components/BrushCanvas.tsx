// Process 2, [human select]: brush over the scheme to make masked_region.
import { useEffect, useRef } from 'react';
import { finalize, type Mask } from '../tools/segment';

interface Props {
  src: string;
  width: number;
  height: number;
  brush: number;
  clearKey: number;
  onChange: (m: Mask | null) => void;
}

export function BrushCanvas({ src, width, height, brush, clearKey, onChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearKey, src, width, height]);

  const toCanvas = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * width, y: ((e.clientY - r.top) / r.height) * height };
  };
  const stroke = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const ctx = canvas.current!.getContext('2d')!;
    ctx.strokeStyle = 'rgba(255, 0, 170, 0.45)';
    ctx.lineWidth = brush;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  const emit = () => {
    const data = canvas.current!.getContext('2d')!.getImageData(0, 0, width, height).data;
    const bits = new Uint8Array(width * height);
    for (let i = 0; i < bits.length; i++) bits[i] = data[i * 4 + 3] > 0 ? 1 : 0;
    const m = finalize(bits, width, height);
    onChange(m.area ? m : null);
  };

  return (
    <div className="stage">
      <img src={src} width={width} height={height} alt="scheme" draggable={false} />
      <canvas
        ref={canvas}
        width={width}
        height={height}
        className="overlay brush"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture(e.pointerId);
          const p = toCanvas(e);
          drawing.current = p;
          stroke(p, p);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = toCanvas(e);
          stroke(drawing.current, p);
          drawing.current = p;
        }}
        onPointerUp={() => {
          drawing.current = null;
          emit();
        }}
      />
    </div>
  );
}
