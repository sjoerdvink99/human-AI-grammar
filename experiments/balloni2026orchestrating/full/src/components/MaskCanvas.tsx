// [human specify] → masks: paint regions directly on a selected view.
import { useEffect, useRef, useState } from 'react';

const SIZE = 512;

interface Props {
  image: string;
  strokes?: string; // persisted stroke layer (PNG data URL) so masks survive "adjust & retry"
  onChange: (strokes: string | undefined) => void;
}

export function MaskCanvas({ image, strokes, onChange }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [brush, setBrush] = useState(36);
  const [erase, setErase] = useState(false);

  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.clearRect(0, 0, SIZE, SIZE);
    if (strokes) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0);
      img.src = strokes;
    }
    // only on mount / external reset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE };
  };
  const paint = (p: { x: number; y: number }) => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#ff2d55';
    ctx.lineWidth = brush;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const from = last.current ?? p;
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(p.x + 0.01, p.y);
    ctx.stroke();
    last.current = p;
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    onChange(ref.current!.toDataURL('image/png'));
  };
  const clear = () => {
    ref.current!.getContext('2d')!.clearRect(0, 0, SIZE, SIZE);
    onChange(undefined);
  };

  return (
    <div className="mask-editor">
      <div className="mask-stack">
        <img src={image} alt="" draggable={false} />
        <canvas
          ref={ref}
          width={SIZE}
          height={SIZE}
          onPointerDown={(e) => {
            (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
            drawing.current = true;
            paint(pos(e));
          }}
          onPointerMove={(e) => drawing.current && paint(pos(e))}
          onPointerUp={end}
          onPointerLeave={end}
        />
      </div>
      <div className="mask-tools">
        <label>
          Brush <input type="range" min={6} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} />
        </label>
        <button className={erase ? 'ghost active' : 'ghost'} onClick={() => setErase(!erase)}>
          {erase ? 'Eraser on' : 'Eraser'}
        </button>
        <button className="ghost" onClick={clear}>
          Clear
        </button>
      </div>
    </div>
  );
}

/** Convert a stroke layer (coloured strokes on transparent) to a mask PNG: white = repaint, black = keep. */
export function strokesToMask(strokes: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const white = document.createElement('canvas');
      white.width = white.height = SIZE;
      const w = white.getContext('2d')!;
      w.drawImage(img, 0, 0, SIZE, SIZE);
      w.globalCompositeOperation = 'source-in';
      w.fillStyle = '#fff';
      w.fillRect(0, 0, SIZE, SIZE);
      const out = document.createElement('canvas');
      out.width = out.height = SIZE;
      const o = out.getContext('2d')!;
      o.fillStyle = '#000';
      o.fillRect(0, 0, SIZE, SIZE);
      o.drawImage(white, 0, 0);
      resolve(out.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('mask unreadable'));
    img.src = strokes;
  });
}
