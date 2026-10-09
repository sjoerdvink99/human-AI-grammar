import { forwardRef, useImperativeHandle, useRef } from "react";

export interface PaintLayerHandle {
  /** r5 as a transparent PNG data URL */
  toDataUrl(): string;
  clear(): void;
}

interface Props {
  width: number;
  height: number;
  color: string;
  size: number;
  onStroke: () => void;
}

/** [human generate]: the user paints new visual content (r5) over the render. */
export const PaintLayer = forwardRef<PaintLayerHandle, Props>(function PaintLayer({ width, height, color, size, onStroke }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);

  useImperativeHandle(ref, () => ({
    toDataUrl: () => canvas.current!.toDataURL("image/png"),
    clear: () => canvas.current!.getContext("2d")!.clearRect(0, 0, width, height),
  }));

  const pos = (e: React.PointerEvent) => {
    const b = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * width, y: ((e.clientY - b.top) / b.height) * height };
  };

  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };

  return (
    <canvas
      ref={canvas}
      className="overlay paint"
      width={width}
      height={height}
      onPointerDown={(e) => {
        canvas.current!.setPointerCapture(e.pointerId);
        const p = pos(e);
        last.current = p;
        line(p, { x: p.x + 0.01, y: p.y });
      }}
      onPointerMove={(e) => {
        if (!last.current) return;
        const p = pos(e);
        line(last.current, p);
        last.current = p;
      }}
      onPointerUp={() => {
        if (last.current) onStroke();
        last.current = null;
      }}
    />
  );
});
