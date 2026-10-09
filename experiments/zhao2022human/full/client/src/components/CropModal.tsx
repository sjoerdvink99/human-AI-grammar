// Optional crop of a positive patch to isolate the visual pattern (part of process 3 [human assign]).
import { useRef, useState } from "react";
import { fileUrl } from "../api";
import type { LabeledPatch, Patch } from "../types";

type Crop = NonNullable<LabeledPatch["crop"]>;

export default function CropModal({ patch, initial, onDone, onCancel }: { patch: Patch; initial?: Crop; onDone: (c: Crop | undefined) => void; onCancel: () => void }) {
  const S = 280;
  const ref = useRef<HTMLDivElement>(null);
  const [crop, setCrop] = useState<Crop | undefined>(initial);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const pos = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / S)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / S)) };
  };
  return (
    <div className="modal-bg" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Crop positive example</h3>
        <p className="muted">Drag a rectangle around the part that shows the concept.</p>
        <div
          ref={ref}
          className="crop-area"
          style={{ width: S, height: S }}
          onMouseDown={(e) => { const p = pos(e); setStart(p); setCrop({ x: p.x, y: p.y, w: 0, h: 0 }); }}
          onMouseMove={(e) => {
            if (!start) return;
            const p = pos(e);
            setCrop({ x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) });
          }}
          onMouseUp={() => setStart(null)}
        >
          <img src={fileUrl(patch.file)} alt="" draggable={false} style={{ width: S, height: S, imageRendering: "pixelated" }} />
          {crop && <div className="crop-rect" style={{ left: crop.x * S, top: crop.y * S, width: crop.w * S, height: crop.h * S }} />}
        </div>
        <div className="row">
          <button onClick={() => onDone(crop && crop.w > 0.08 && crop.h > 0.08 ? crop : undefined)}>Use crop</button>
          <button onClick={() => onDone(undefined)}>No crop</button>
          <button className="ghost" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
