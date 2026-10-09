/**
 * Large view of one source image (source_images_1) where the designer circles
 * object_region_1 / color_region_1 / texture_region_1 depending on the active pen.
 */
import { useEffect, useRef, useState } from 'react';
import type { Pen, Point, Region, SourceImage } from '../types';
import { loadImage } from '../canvas/images';

const MAX = 340;

interface Props {
  source: SourceImage;
  pen: Pen;
  onRegion: (img: HTMLImageElement, region: Region) => void;
}

export function SourceViewer({ source, pen, onRegion }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draft = useRef<Point[] | null>(null);
  const [lastRegion, setLastRegion] = useState<Point[] | null>(null);

  useEffect(() => {
    setImg(null);
    setError(null);
    setLastRegion(null);
    loadImage(source.full).then(setImg, () => setError('Could not load this image.'));
  }, [source.full]);

  const scale = img ? Math.min(MAX / img.naturalWidth, MAX / img.naturalHeight, 1) : 1;
  const dw = img ? Math.round(img.naturalWidth * scale) : MAX;
  const dh = img ? Math.round(img.naturalHeight * scale) : 200;
  const takesMaterial = pen === 'object' || pen === 'color' || pen === 'texture';
  const rectMode = pen === 'texture';

  const redraw = (pts: Point[] | null) => {
    const c = canvasRef.current;
    if (!c || !img) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, dw, dh);
    if (pts && pts.length > 1) {
      ctx.save();
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = 'rgba(80,140,255,0.18)';
      ctx.fill();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  };

  useEffect(() => redraw(lastRegion));

  const pos = (e: React.PointerEvent): Point => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(dw, e.clientX - r.left)), y: Math.max(0, Math.min(dh, e.clientY - r.top)) };
  };

  const rectFrom = (a: Point, b: Point): Point[] => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];

  return (
    <div className="source-viewer">
      {error && <div className="error">{error}</div>}
      <canvas
        ref={canvasRef}
        width={dw}
        height={dh}
        style={{ cursor: takesMaterial ? 'crosshair' : 'not-allowed' }}
        onPointerDown={(e) => {
          if (!takesMaterial || !img) return;
          (e.target as Element).setPointerCapture(e.pointerId);
          draft.current = [pos(e)];
        }}
        onPointerMove={(e) => {
          if (!draft.current) return;
          const p = pos(e);
          if (rectMode) draft.current = [draft.current[0], p];
          else draft.current.push(p);
          redraw(rectMode ? rectFrom(draft.current[0], p) : draft.current);
        }}
        onPointerUp={() => {
          const d = draft.current;
          draft.current = null;
          if (!d || !img || d.length < 2) return;
          const shown = rectMode ? rectFrom(d[0], d[d.length - 1]) : d;
          setLastRegion(shown);
          const region = shown.map((p) => ({ x: p.x / scale, y: p.y / scale }));
          onRegion(img, region);
        }}
      />
      <div className="hint">
        {pen === 'object' && 'Object pen: circle an object to cut it out onto the canvas.'}
        {pen === 'color' && 'Color pen: circle an area to extract a six-colour palette.'}
        {pen === 'texture' && 'Texture pen: drag a rectangle over a textured area to load it into the brush.'}
        {!takesMaterial && 'Pick the object, color or texture pen to take material from this image.'}
      </div>
      {source.credit && <div className="credit">{source.title} — {source.credit}</div>}
    </div>
  );
}
