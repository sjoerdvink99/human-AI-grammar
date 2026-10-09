/** [human specify] visual instruction (r8 / r17): draw ridge / valley / river / peak strokes over a relief view. */
import { useEffect, useRef, useState } from 'react';
import type { Stroke, StrokeKind } from '../shared';
import { STROKE_COLORS, drawStrokes } from '../lib/render';

interface Props {
  background?: string; // relief image of the frame being sketched on
  strokes: Stroke[];
  onChange: (s: Stroke[]) => void;
  size?: number;
  disabled?: boolean;
}

const KINDS: StrokeKind[] = ['ridge', 'valley', 'river', 'peak'];

export function SketchCanvas({ background, strokes, onChange, size = 360, disabled }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [kind, setKind] = useState<StrokeKind>('ridge');
  const [current, setCurrent] = useState<Stroke | null>(null);
  const bgImg = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!background) {
      bgImg.current = null;
      redraw();
      return;
    }
    const img = new Image();
    img.onload = () => {
      bgImg.current = img;
      redraw();
    };
    img.src = background;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [background]);

  useEffect(redraw);

  function redraw() {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);
    if (bgImg.current) {
      ctx.drawImage(bgImg.current, 0, 0, size, size);
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fillRect(0, 0, size, size);
    } else {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, size, size);
    }
    drawStrokes(ctx, current ? [...strokes, current] : strokes, size, size, size / 45);
  }

  function pt(e: React.PointerEvent): [number, number] {
    const r = ref.current!.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
  }

  return (
    <div className="sketch">
      <div className="toolbar">
        {KINDS.map((k) => (
          <button
            key={k}
            className={k === kind ? 'tool active' : 'tool'}
            onClick={() => setKind(k)}
            title={`Draw ${k}`}
          >
            <span className="swatch" style={{ background: STROKE_COLORS[k] }} /> {k}
          </button>
        ))}
        <span className="spacer" />
        <button onClick={() => onChange(strokes.slice(0, -1))} disabled={!strokes.length || disabled}>
          Undo stroke
        </button>
        <button onClick={() => onChange([])} disabled={!strokes.length || disabled}>
          Clear
        </button>
      </div>
      <canvas
        ref={ref}
        width={size}
        height={size}
        className={disabled ? 'canvas disabled' : 'canvas'}
        onPointerDown={(e) => {
          if (disabled) return;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const p = pt(e);
          if (kind === 'peak') onChange([...strokes, { kind, points: [p] }]);
          else setCurrent({ kind, points: [p] });
        }}
        onPointerMove={(e) => {
          if (!current) return;
          const p = pt(e);
          const last = current.points[current.points.length - 1];
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.015) setCurrent({ ...current, points: [...current.points, p] });
        }}
        onPointerUp={() => {
          if (current && current.points.length > 1) onChange([...strokes, current]);
          setCurrent(null);
        }}
      />
      <div className="hint">{strokes.length} stroke{strokes.length === 1 ? '' : 's'} · click for peaks, drag for lines</div>
    </div>
  );
}
