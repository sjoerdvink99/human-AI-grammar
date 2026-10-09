// Process 2: human select (masked_region) → human specify (local_edit) → model_2 modify~ (regenerated_scheme)
import { useEffect, useRef, useState } from "react";
import { inpaintRegion } from "../api";
import type { MaskedRegion, Scheme } from "../domain/types";
import { IMAGE_H, IMAGE_W } from "../domain/types";
import { svgDataUrl } from "../tools/svg";
import { ReviewPair } from "./ReviewPair";

interface Props {
  scheme: Scheme;
  onAccept(svg: string, note: string): void;
}

function bboxOf(stamps: MaskedRegion["stamps"]): MaskedRegion["bbox"] {
  const x0 = Math.max(0, Math.min(...stamps.map((s) => s.x - s.r)));
  const y0 = Math.max(0, Math.min(...stamps.map((s) => s.y - s.r)));
  const x1 = Math.min(IMAGE_W, Math.max(...stamps.map((s) => s.x + s.r)));
  const y1 = Math.min(IMAGE_H, Math.max(...stamps.map((s) => s.y + s.r)));
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

export function InpaintPanel({ scheme, onAccept }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stamps, setStamps] = useState<MaskedRegion["stamps"]>([]);
  const [brush, setBrush] = useState(28);
  const [localEdit, setLocalEdit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const painting = useRef(false);

  useEffect(() => { setStamps([]); setResult(null); }, [scheme.id]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, IMAGE_W, IMAGE_H);
    ctx.fillStyle = "rgba(255, 64, 160, 0.45)";
    for (const s of stamps) { ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill(); }
  }, [stamps]);

  const point = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * IMAGE_W, y: ((e.clientY - r.top) / r.height) * IMAGE_H };
  };
  const stamp = (e: React.PointerEvent) => {
    const p = point(e);
    setStamps((s) => {
      const last = s[s.length - 1];
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < brush * 0.35) return s;
      return [...s, { ...p, r: brush }];
    });
  };

  const run = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      const maskedRegion: MaskedRegion = { stamps, bbox: bboxOf(stamps) };
      const { svg } = await inpaintRegion({ scheme: scheme.svg, maskedRegion, localEdit });
      setResult(svg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <ReviewPair
        before={scheme.svg}
        after={result}
        afterLabel="regenerated_scheme"
        onAccept={() => { onAccept(result, `Inpaint: ${localEdit}`); setResult(null); setStamps([]); setLocalEdit(""); }}
        onDiscard={() => setResult(null)}
        onRetry={run}
        busy={busy}
      />
    );
  }

  return (
    <div className="panel-body">
      <p className="hint">1 · Paint over the area to change. 2 · Describe the change. Only the painted area will be replaced.</p>
      <div className="scheme-stage">
        <img src={svgDataUrl(scheme.svg)} alt="current scheme" draggable={false} />
        <canvas
          ref={canvasRef}
          width={IMAGE_W}
          height={IMAGE_H}
          className="overlay paint"
          onPointerDown={(e) => { painting.current = true; (e.target as Element).setPointerCapture(e.pointerId); stamp(e); }}
          onPointerMove={(e) => painting.current && stamp(e)}
          onPointerUp={() => (painting.current = false)}
        />
        {busy && <div className="busy-overlay">model_2 is repainting the region…</div>}
      </div>
      <div className="row">
        <label className="small">Brush <input type="range" min={8} max={70} value={brush} onChange={(e) => setBrush(+e.target.value)} /></label>
        <button onClick={() => setStamps([])} disabled={!stamps.length || busy}>Clear mask</button>
      </div>
      <label className="field-label">Edit for the masked region (local_edit)</label>
      <div className="row">
        <input
          className="grow"
          value={localEdit}
          onChange={(e) => setLocalEdit(e.target.value)}
          placeholder="e.g. turn this into a children's playground with sand and a climbing frame"
          onKeyDown={(e) => e.key === "Enter" && stamps.length && localEdit.trim() && !busy && run()}
        />
        <button className="primary" onClick={run} disabled={!stamps.length || !localEdit.trim() || busy}>
          {busy ? "Regenerating…" : "Regenerate region"}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  );
}
