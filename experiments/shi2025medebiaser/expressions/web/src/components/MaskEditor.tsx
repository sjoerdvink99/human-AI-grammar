// [human_1 specify] -> annotation_masks_1: paint where the model *should* look for the focus label.
import { useEffect, useRef, useState } from 'react';
import { IMAGE_SIZE } from '../../../shared/types.ts';
import { decodeMask, encodeMask } from '../../../shared/translate.ts';
import { drawHeat, drawMaskOutline, loadImage } from './HeatImage.tsx';

export function MaskEditor(props: {
  imageId: string;
  grid: number[] | null;
  value: string | null;
  onChange: (mask: string | null) => void;
  disabled?: boolean;
  size?: number;
}) {
  const { imageId, grid, value, onChange, disabled, size = 224 } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const mask = useRef<Uint8Array>(value ? decodeMask(value) : new Uint8Array(IMAGE_SIZE * IMAGE_SIZE));
  const [tool, setTool] = useState<'brush' | 'eraser' | 'box'>('brush');
  const [radius, setRadius] = useState(5);
  const [showHeat, setShowHeat] = useState(true);
  const [, force] = useState(0);
  const drag = useRef<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const painting = useRef(false);

  useEffect(() => {
    mask.current = value ? decodeMask(value) : new Uint8Array(IMAGE_SIZE * IMAGE_SIZE);
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, imageId, showHeat, grid]);

  async function redraw() {
    const img = await loadImage(imageId);
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    if (showHeat && grid) drawHeat(ctx, grid, size, false);
    const s = size / IMAGE_SIZE;
    ctx.fillStyle = 'rgba(0, 224, 138, 0.35)';
    for (let i = 0; i < mask.current.length; i++) if (mask.current[i]) ctx.fillRect((i % IMAGE_SIZE) * s, Math.floor(i / IMAGE_SIZE) * s, s, s);
    drawMaskOutline(ctx, mask.current, size);
    if (drag.current) {
      const d = drag.current;
      ctx.strokeStyle = '#00e08a';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.min(d.x0, d.x) * s, Math.min(d.y0, d.y) * s, Math.abs(d.x - d.x0) * s, Math.abs(d.y - d.y0) * s);
      ctx.setLineDash([]);
    }
  }

  function pos(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * IMAGE_SIZE, y: ((e.clientY - r.top) / r.height) * IMAGE_SIZE };
  }

  function paint(x: number, y: number) {
    const v = tool === 'eraser' ? 0 : 1;
    for (let yy = Math.floor(y - radius); yy <= y + radius; yy++)
      for (let xx = Math.floor(x - radius); xx <= x + radius; xx++) {
        if (xx < 0 || yy < 0 || xx >= IMAGE_SIZE || yy >= IMAGE_SIZE) continue;
        if ((xx - x) ** 2 + (yy - y) ** 2 <= radius * radius) mask.current[yy * IMAGE_SIZE + xx] = v;
      }
    redraw();
  }

  function commit() {
    const any = mask.current.some((v) => v);
    onChange(any ? encodeMask(mask.current) : null);
    force((n) => n + 1);
  }

  return (
    <div className={`mask-editor ${disabled ? 'disabled' : ''}`}>
      <canvas
        ref={ref}
        width={size}
        height={size}
        style={{ touchAction: 'none', cursor: disabled ? 'not-allowed' : 'crosshair' }}
        onPointerDown={(e) => {
          if (disabled) return;
          (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
          const p = pos(e);
          if (tool === 'box') drag.current = { x0: p.x, y0: p.y, x: p.x, y: p.y };
          else {
            painting.current = true;
            paint(p.x, p.y);
          }
        }}
        onPointerMove={(e) => {
          const p = pos(e);
          if (drag.current) {
            drag.current.x = p.x;
            drag.current.y = p.y;
            redraw();
          } else if (painting.current) paint(p.x, p.y);
        }}
        onPointerUp={() => {
          if (drag.current) {
            const d = drag.current;
            for (let y = Math.floor(Math.min(d.y0, d.y)); y < Math.max(d.y0, d.y); y++)
              for (let x = Math.floor(Math.min(d.x0, d.x)); x < Math.max(d.x0, d.x); x++)
                if (x >= 0 && y >= 0 && x < IMAGE_SIZE && y < IMAGE_SIZE) mask.current[y * IMAGE_SIZE + x] = 1;
            drag.current = null;
            redraw();
            commit();
          } else if (painting.current) {
            painting.current = false;
            commit();
          }
        }}
      />
      <div className="mask-tools">
        {(['brush', 'box', 'eraser'] as const).map((t) => (
          <button key={t} className={tool === t ? 'on small' : 'small'} onClick={() => setTool(t)} disabled={disabled}>
            {t}
          </button>
        ))}
        <label className="small-label">
          size
          <input type="range" min={2} max={12} value={radius} onChange={(e) => setRadius(Number(e.target.value))} />
        </label>
        <button className="small" disabled={disabled} onClick={() => { mask.current.fill(0); redraw(); commit(); }}>
          clear
        </button>
        <label className="small-label">
          <input type="checkbox" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} /> heatmap
        </label>
      </div>
    </div>
  );
}
