import { useRef, useState } from "react";
import { svgUrl } from "../api";
import type { Region } from "../types";

const SIZE = 512;

/** P2.2 (spatial part): draw rectangular edit regions (r12) directly on an image. Coordinates are in 512-px image space. */
export function RegionCanvas({ svg, regions, onChange, disabled }: { svg: string; regions: Region[]; onChange: (r: Region[]) => void; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Region | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  const toImage = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(SIZE, ((e.clientX - b.left) / b.width) * SIZE)),
      y: Math.max(0, Math.min(SIZE, ((e.clientY - b.top) / b.height) * SIZE)),
    };
  };

  return (
    <div
      ref={ref}
      className="region-canvas"
      onPointerDown={(e) => {
        if (disabled || (e.target as HTMLElement).closest("button")) return;
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = toImage(e);
        setDraft({ ...start.current, w: 0, h: 0 });
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const p = toImage(e);
        const s = start.current;
        setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
      }}
      onPointerUp={() => {
        if (draft && draft.w > 8 && draft.h > 8) onChange([...regions, roundR(draft)]);
        start.current = null;
        setDraft(null);
      }}
    >
      <img src={svgUrl(svg)} alt="" draggable={false} />
      {[...regions, ...(draft ? [draft] : [])].map((r, i) => (
        <div
          key={i}
          className={`region ${i >= regions.length ? "draft" : ""}`}
          style={{ left: `${(r.x / SIZE) * 100}%`, top: `${(r.y / SIZE) * 100}%`, width: `${(r.w / SIZE) * 100}%`, height: `${(r.h / SIZE) * 100}%` }}
        >
          {i < regions.length && !disabled && (
            <button title="Remove region" onClick={() => onChange(regions.filter((_, j) => j !== i))}>
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const roundR = (r: Region): Region => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });
