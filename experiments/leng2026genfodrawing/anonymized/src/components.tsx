import { useRef, useState, type ReactNode } from "react";
import type { Box } from "../shared/schemas.ts";

/** Runs an async action with loading + error state (handles the `~` generative steps). */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label); setError(null);
    try { return await fn(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return undefined; }
    finally { setBusy(null); }
  }
  return { busy, error, run, setBusy };
}

export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (busy) return <div className="status busy"><span className="spinner" /> {busy}</div>;
  if (error) return <div className="status error">⚠ {error}</div>;
  return null;
}

export function Panel({ title, tag, children, className }: { title: string; tag?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className ?? ""}`}>
      <header>{title}{tag && <span className="tag">{tag}</span>}</header>
      {children}
    </section>
  );
}

/**
 * Draw a rectangle directly on an image (used for r2 region and r30 crop selection).
 * Coordinates are reported in the image's natural pixel space.
 */
export function BoxSelect({ src, naturalW, naturalH, value, onChange, overlay, maxH = 520 }: {
  src: string; naturalW: number; naturalH: number; value?: Box; onChange: (b: Box) => void; overlay?: ReactNode; maxH?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; b: Box } | null>(null);
  const toNat = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return {
      x: Math.min(Math.max(((e.clientX - r.left) / r.width) * naturalW, 0), naturalW),
      y: Math.min(Math.max(((e.clientY - r.top) / r.height) * naturalH, 0), naturalH),
    };
  };
  const shown = drag?.b ?? value;
  return (
    <div
      ref={ref}
      className="boxselect"
      style={{ aspectRatio: `${naturalW} / ${naturalH}`, width: `min(100%, ${(maxH * naturalW) / naturalH}px)`, backgroundImage: `url("${src}")` }}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        const p = toNat(e);
        setDrag({ x0: p.x, y0: p.y, b: { x: p.x, y: p.y, w: 0, h: 0 } });
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const p = toNat(e);
        setDrag({ ...drag, b: { x: Math.min(drag.x0, p.x), y: Math.min(drag.y0, p.y), w: Math.abs(p.x - drag.x0), h: Math.abs(p.y - drag.y0) } });
      }}
      onPointerUp={() => {
        if (drag && drag.b.w > 4 && drag.b.h > 4) onChange(drag.b);
        setDrag(null);
      }}
    >
      <svg viewBox={`0 0 ${naturalW} ${naturalH}`} preserveAspectRatio="none">
        {overlay}
        {shown && <rect x={shown.x} y={shown.y} width={shown.w} height={shown.h} className="selbox" />}
      </svg>
    </div>
  );
}
