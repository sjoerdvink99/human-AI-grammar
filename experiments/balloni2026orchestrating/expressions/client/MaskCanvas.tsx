// (masks: selection spatial)* — painted directly on top of a view.
import { useEffect, useRef, useState } from 'react';

const SIZE = 512;

export function MaskCanvas({ imageSrc, label, onChange }: { imageSrc: string; label: string; onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [brush, setBrush] = useState(40);
  const [erase, setErase] = useState(false);
  const drawing = useRef(false);
  const last = useRef<[number, number] | null>(null);

  useEffect(() => onChange(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE];
  };
  const stroke = (to: [number, number]) => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = ctx.fillStyle = 'rgb(255,0,80)';
    ctx.lineWidth = brush;
    ctx.lineCap = ctx.lineJoin = 'round';
    const from = last.current ?? to;
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(to[0], to[1]);
    ctx.stroke();
    last.current = to;
  };
  const emit = () => {
    const c = ref.current!;
    const d = c.getContext('2d')!.getImageData(0, 0, SIZE, SIZE).data;
    let any = false;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 32) { any = true; break; }
    onChange(any ? c.toDataURL('image/png') : null);
  };

  return (
    <div className="mask-editor">
      <div className="mask-stage">
        <img src={imageSrc} alt={label} draggable={false} />
        <canvas
          ref={ref}
          width={SIZE}
          height={SIZE}
          onPointerDown={(e) => {
            drawing.current = true;
            last.current = null;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            stroke(pos(e));
          }}
          onPointerMove={(e) => drawing.current && stroke(pos(e))}
          onPointerUp={() => {
            drawing.current = false;
            emit();
          }}
        />
      </div>
      <div className="mask-tools">
        <span className="muted">{label}</span>
        <label>
          brush <input type="range" min={8} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} />
        </label>
        <button className={erase ? 'small active' : 'small'} onClick={() => setErase(!erase)}>
          {erase ? 'Eraser' : 'Brush'}
        </button>
        <button
          className="small"
          onClick={() => {
            const c = ref.current!;
            c.getContext('2d')!.clearRect(0, 0, SIZE, SIZE);
            emit();
          }}
        >
          Clear
        </button>
        <button
          className="small"
          title="Mask the whole view"
          onClick={() => {
            const ctx = ref.current!.getContext('2d')!;
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = 'rgb(255,0,80)';
            ctx.fillRect(0, 0, SIZE, SIZE);
            emit();
          }}
        >
          All
        </button>
      </div>
    </div>
  );
}
