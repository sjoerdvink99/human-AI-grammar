import { useEffect, useMemo, useRef, useState } from 'react';
import type { ControlPoint, Terrain, ViewSpec } from '../design/types';
import { makeSampleOverlay, translateOverlay, camera } from '../render/render';
import { modifyRegistration } from '../tools/tool1';

/**
 * P12 — r1 + r26 (overlay image)
 *   → [human specify] r27 (control-point pairs, clicked on image and terrain)
 *   → [tool_1 modify] r28 (affine registration)
 *   → [tool_1 translate] r29 (terrain with registered overlay)
 */
export function OverlayPanel({ terrain, style }: { terrain: Terrain; style: ViewSpec }) {
  const [r26, setR26] = useState<HTMLCanvasElement | HTMLImageElement>(() => makeSampleOverlay(terrain));
  const [r27, setR27] = useState<ControlPoint[]>([]);
  const [pendingImg, setPendingImg] = useState<{ x: number; y: number } | null>(null);
  const [opacity, setOpacity] = useState(0.6);
  const imgCanvas = useRef<HTMLCanvasElement>(null);
  const terrCanvas = useRef<HTMLCanvasElement>(null);

  const IMG_W = 460, IMG_H = 360, TER_W = 520, TER_H = 390;
  const imgScale = Math.min(IMG_W / r26.width, IMG_H / r26.height);

  // [tool_1 modify] r27 → r28
  const r28 = useMemo(() => modifyRegistration(r27, opacity), [r27, opacity]);

  useEffect(() => {
    const c = imgCanvas.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ddd';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(r26, 0, 0, r26.width * imgScale, r26.height * imgScale);
    const pts = [...r27.map((p) => p.img), ...(pendingImg ? [pendingImg] : [])];
    pts.forEach((p, i) => marker(ctx, p.x * imgScale, p.y * imgScale, String(i + 1), i === r27.length ? '#ff8a00' : '#d12f1f'));
  }, [r26, r27, pendingImg, imgScale]);

  // [tool_1 translate] r1 + r26 + r28 → r29
  useEffect(() => {
    const c = terrCanvas.current;
    if (!c) return;
    const cam = translateOverlay(c, terrain, style, r26, r28);
    const ctx = c.getContext('2d')!;
    r27.forEach((p, i) => {
      const [x, y] = cam.toScreen(p.terrain.x, p.terrain.y);
      marker(ctx, x, y, String(i + 1), '#d12f1f');
    });
  }, [terrain, style, r26, r28, r27]);

  const onImgClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / imgScale;
    const y = (e.clientY - r.top) / imgScale;
    if (x > r26.width || y > r26.height) return;
    setPendingImg({ x, y });
  };
  const onTerrClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!pendingImg) return;
    const r = e.currentTarget.getBoundingClientRect();
    const cam = camera(terrain, { cx: terrain.width / 2, cy: terrain.height / 2, zoom: 1 }, TER_W, TER_H);
    const [tx, ty] = cam.toTerrain(e.clientX - r.left, e.clientY - r.top);
    setR27((p) => [...p, { img: pendingImg, terrain: { x: tx, y: ty } }]);
    setPendingImg(null);
  };

  const onUpload = (f: File | undefined) => {
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      setR26(img);
      setR27([]);
      setPendingImg(null);
    };
    img.src = url;
  };

  const step = pendingImg ? `Now click the same place on the terrain (point ${r27.length + 1}).` : r27.length < 3 ? `Click a recognisable point on the image (${r27.length}/3 pairs).` : 'Registered. Add more pairs to improve the fit.';

  return (
    <div className="overlay-panel">
      <div className="overlay-toolbar">
        <label className="button">
          Upload image…
          <input type="file" accept="image/*" hidden onChange={(e) => onUpload(e.target.files?.[0])} />
        </label>
        <button onClick={() => { setR26(makeSampleOverlay(terrain)); setR27([]); setPendingImg(null); }}>Use sample sheet</button>
        <button onClick={() => { setR27((p) => p.slice(0, -1)); setPendingImg(null); }} disabled={!r27.length && !pendingImg}>Undo point</button>
        <button onClick={() => { setR27([]); setPendingImg(null); }} disabled={!r27.length}>Clear</button>
        <label className="row small">
          Opacity
          <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(parseFloat(e.target.value))} />
        </label>
      </div>
      <div className="hint">{step}</div>
      <div className="overlay-canvases">
        <figure>
          <canvas ref={imgCanvas} width={IMG_W} height={IMG_H} onClick={onImgClick} style={{ cursor: 'crosshair' }} className="framed" />
          <figcaption><span className="tag">r26</span> overlay image</figcaption>
        </figure>
        <figure>
          <canvas ref={terrCanvas} width={TER_W} height={TER_H} onClick={onTerrClick} style={{ cursor: pendingImg ? 'crosshair' : 'not-allowed' }} className="framed" />
          <figcaption><span className="tag">r29</span> terrain + registered overlay</figcaption>
        </figure>
      </div>
      <div className="trace small">
        <span className="tag">r28</span>{' '}
        {r28 ? (
          <code>
            X = {r28.a.toFixed(3)}·u + {r28.b.toFixed(3)}·v + {r28.c.toFixed(1)} ; Y = {r28.d.toFixed(3)}·u + {r28.e.toFixed(3)}·v + {r28.f.toFixed(1)} · mean residual {r28.residual.toFixed(2)} cells
          </code>
        ) : (
          <span className="muted">needs 3 non-collinear point pairs</span>
        )}
      </div>
    </div>
  );
}

function marker(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string) {
  ctx.beginPath();
  ctx.arc(x, y, 8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}
