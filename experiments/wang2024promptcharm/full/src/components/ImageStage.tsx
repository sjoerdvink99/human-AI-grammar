// Main image view. Explain mode shows token_explanation_view (attention heatmap overlay, process 6);
// Inpaint mode lets the user brush inpainting_mask on the image (process 8, human select).
import { useEffect, useRef } from "react";
import { GRID, IMAGE_SIZE, type MaskDab } from "../../shared/types";
import { svgUrl } from "../lib/api";

interface Props {
  svg: string | null;
  mode: "explain" | "inpaint";
  overlayMap: number[] | null;
  mask: MaskDab[];
  onMaskChange: (m: MaskDab[]) => void;
  brushSize: number;
  busy?: string | null;
}

function heat(v: number): [number, number, number, number] {
  // spotlight: regions the token does not attend to are dimmed, attended regions stay visible
  return [10, 12, 30, Math.round((1 - Math.min(1, v)) * 0.78 * 255)];
}

export function ImageStage({ svg, mode, overlayMap, mask, onMaskChange, brushSize, busy }: Props) {
  const heatRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const c = heatRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, GRID, GRID);
    if (!overlayMap) return;
    const img = ctx.createImageData(GRID, GRID);
    overlayMap.forEach((v, i) => img.data.set(heat(v), i * 4));
    ctx.putImageData(img, 0, 0);
  }, [overlayMap]);

  useEffect(() => {
    const c = maskRef.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    ctx.fillStyle = "rgba(230, 30, 90, 0.45)";
    for (const d of mask) {
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [mask]);

  const toImageCoords = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * IMAGE_SIZE, y: ((e.clientY - r.top) / r.height) * IMAGE_SIZE };
  };
  const addDab = (e: React.PointerEvent) => {
    const p = toImageCoords(e);
    const last = mask[mask.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < brushSize / 4) return;
    onMaskChange([...mask, { ...p, r: brushSize / 2 }]);
  };

  return (
    <div className="stage">
      {svg ? <img className="stage-img" src={svgUrl(svg)} alt="generated" /> : <div className="stage-empty">No image yet — describe it and press Generate.</div>}
      <canvas ref={heatRef} width={GRID} height={GRID} className="stage-heat" style={{ opacity: mode === "explain" && overlayMap ? 1 : 0 }} />
      <canvas
        ref={maskRef}
        width={IMAGE_SIZE}
        height={IMAGE_SIZE}
        className={`stage-mask ${mode === "inpaint" ? "active" : ""}`}
        onPointerDown={(e) => {
          if (mode !== "inpaint" || !svg) return;
          drawing.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          addDab(e);
        }}
        onPointerMove={(e) => drawing.current && addDab(e)}
        onPointerUp={() => (drawing.current = false)}
      />
      {busy && <div className="stage-busy"><div className="spinner" />{busy}</div>}
    </div>
  );
}
