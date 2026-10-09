// The tabletop: projected layout + physical figurines the demonstrator moves by hand (drag, wheel to turn).
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Figurine, ProjectedLayout } from "../../shared/types.ts";
import { drawFigurine, FIGURINE_RADIUS, type Pose } from "../tools/markers.ts";

export interface TabletopHandle {
  canvas: HTMLCanvasElement | null;
}

interface Props {
  projected: ProjectedLayout;
  poses: Record<Figurine, Pose>;
  movable: Figurine[];
  onPose: (who: Figurine, p: Pose) => void;
  overlay?: (ctx: CanvasRenderingContext2D) => void;
}

export const Tabletop = forwardRef<TabletopHandle, Props>(function Tabletop({ projected, poses, movable, onPose, overlay }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ who: Figurine; dx: number; dy: number } | null>(null);
  const posesRef = useRef(poses);
  posesRef.current = poses;
  useImperativeHandle(ref, () => ({ get canvas() { return canvasRef.current; } }));

  const draw = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (imgRef.current?.complete) ctx.drawImage(imgRef.current, 0, 0);
    (["human", "robot"] as Figurine[]).forEach((w) => drawFigurine(ctx, w, posesRef.current[w], drag.current?.who === w));
    overlay?.(ctx);
  };

  useEffect(() => {
    const img = new Image();
    img.onload = draw;
    img.src = projected.dataUrl;
    imgRef.current = img;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projected.dataUrl]);
  useEffect(draw);

  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * projected.width) / r.width, y: ((e.clientY - r.top) * projected.height) / r.height };
  };
  const hit = (x: number, y: number) =>
    movable.find((w) => Math.hypot(poses[w].x - x, poses[w].y - y) <= FIGURINE_RADIUS + 4) ?? null;

  return (
    <canvas
      ref={canvasRef}
      className="tabletop"
      width={projected.width}
      height={projected.height}
      onPointerDown={(e) => {
        const p = local(e);
        const who = hit(p.x, p.y);
        if (!who) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { who, dx: poses[who].x - p.x, dy: poses[who].y - p.y };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const p = local(e);
        const { who, dx, dy } = drag.current;
        const old = poses[who];
        const x = Math.max(FIGURINE_RADIUS, Math.min(projected.width - FIGURINE_RADIUS, p.x + dx));
        const y = Math.max(FIGURINE_RADIUS, Math.min(projected.height - FIGURINE_RADIUS, p.y + dy));
        const moved = Math.hypot(x - old.x, y - old.y);
        onPose(who, { x, y, theta: moved > 2 ? Math.atan2(y - old.y, x - old.x) : old.theta });
      }}
      onPointerUp={() => {
        drag.current = null;
        draw();
      }}
      onWheel={(e) => {
        const p = local(e);
        const who = hit(p.x, p.y);
        if (!who) return;
        onPose(who, { ...poses[who], theta: poses[who].theta + Math.sign(e.deltaY) * 0.26 });
      }}
    />
  );
});
