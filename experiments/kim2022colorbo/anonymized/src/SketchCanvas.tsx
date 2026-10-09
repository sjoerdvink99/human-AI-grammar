// r3 (drawing layer) and r4 (photo layer): two stacked canvases the human draws on / uploads to.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { HEIGHT, Raster, WIDTH } from '../shared/types';
import { sampleSketch } from '../shared/synth';
import { drawRaster, loadImageFile, rasterFromCanvas } from './canvasUtil';

export interface SketchHandle {
  drawing: () => Raster; // r3
  photo: () => Raster | null; // r4
}

interface Props {
  locked: boolean;
  overlay?: (c: HTMLCanvasElement) => void; // pipeline overlay drawn when locked
}

export const SketchCanvas = forwardRef<SketchHandle, Props>(function SketchCanvas({ locked, overlay }, ref) {
  const photoRef = useRef<HTMLCanvasElement>(null);
  const drawRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [hasPhoto, setHasPhoto] = useState(true);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    drawRaster(photoRef.current!, sampleSketch());
  }, []);

  useEffect(() => {
    const c = overlayRef.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    if (locked && overlay) overlay(c);
  }, [locked, overlay]);

  useImperativeHandle(ref, () => ({
    drawing: () => rasterFromCanvas(drawRef.current!),
    photo: () => (hasPhoto ? rasterFromCanvas(photoRef.current!) : null),
  }));

  const pos = (e: React.PointerEvent) => {
    const r = drawRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * WIDTH, y: ((e.clientY - r.top) / r.height) * HEIGHT };
  };
  const onDown = (e: React.PointerEvent) => {
    if (locked) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    last.current = pos(e);
    onMove(e);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!last.current || locked) return;
    const p = pos(e);
    const ctx = drawRef.current!.getContext('2d')!;
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#1d1d1f';
    ctx.lineWidth = tool === 'eraser' ? 18 : 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const onUp = () => (last.current = null);

  const clearPhoto = () => {
    const c = photoRef.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    setHasPhoto(false);
  };

  return (
    <div className="sketch">
      <div className="toolbar">
        <button className={tool === 'pen' ? 'on' : ''} disabled={locked} onClick={() => setTool('pen')}>✏️ Pen</button>
        <button className={tool === 'eraser' ? 'on' : ''} disabled={locked} onClick={() => setTool('eraser')}>⌫ Eraser</button>
        <button disabled={locked} onClick={() => drawRef.current!.getContext('2d')!.clearRect(0, 0, WIDTH, HEIGHT)}>Clear drawing</button>
        <span className="sep" />
        <label className={`filebtn ${locked ? 'disabled' : ''}`}>
          Upload photo
          <input
            type="file"
            accept="image/*"
            disabled={locked}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              drawRaster(photoRef.current!, await loadImageFile(f, WIDTH, HEIGHT));
              setHasPhoto(true);
              e.target.value = '';
            }}
          />
        </label>
        <button disabled={locked} onClick={() => { drawRaster(photoRef.current!, sampleSketch()); setHasPhoto(true); }}>Sample photo</button>
        <button disabled={locked} onClick={clearPhoto}>Remove photo</button>
      </div>
      <div className={`layers ${locked ? 'locked' : ''}`} style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}>
        <canvas ref={photoRef} width={WIDTH} height={HEIGHT} />
        <canvas
          ref={drawRef}
          width={WIDTH}
          height={HEIGHT}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
        />
        <canvas ref={overlayRef} width={WIDTH} height={HEIGHT} className="overlay" />
      </div>
    </div>
  );
});
