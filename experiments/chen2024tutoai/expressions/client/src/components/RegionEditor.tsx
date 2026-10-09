import { useRef, useState } from 'react';

type Box = [number, number, number, number];

/** [human modify] object_regions: draw a new box by dragging, or move the existing box by dragging inside it,
 *  or resize it with the corner handle. Coordinates are normalised to 0..1. */
export default function RegionEditor({
  src,
  box,
  disabled,
  onChange,
}: {
  src: string;
  box: Box | null;
  disabled?: boolean;
  onChange: (b: Box) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Box | null>(null);
  const drag = useRef<{ mode: 'draw' | 'move' | 'resize'; x: number; y: number; start: Box } | null>(null);

  const pt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };

  const down = (e: React.PointerEvent, mode: 'draw' | 'move' | 'resize') => {
    if (disabled) return;
    e.stopPropagation();
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    const p = pt(e);
    const start: Box = mode === 'draw' || !box ? [p.x, p.y, p.x, p.y] : box;
    drag.current = { mode, x: p.x, y: p.y, start };
    setDraft(start);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = pt(e);
    const [a, b, c, f] = d.start;
    if (d.mode === 'draw') setDraft([Math.min(d.x, p.x), Math.min(d.y, p.y), Math.max(d.x, p.x), Math.max(d.y, p.y)]);
    else if (d.mode === 'resize') setDraft([a, b, Math.max(a + 0.02, p.x), Math.max(b + 0.02, p.y)]);
    else {
      const dx = Math.max(-a, Math.min(1 - c, p.x - d.x));
      const dy = Math.max(-b, Math.min(1 - f, p.y - d.y));
      setDraft([a + dx, b + dy, c + dx, f + dy]);
    }
  };
  const up = () => {
    if (drag.current && draft && draft[2] - draft[0] > 0.01 && draft[3] - draft[1] > 0.01) {
      onChange(draft.map((n) => Math.round(n * 1000) / 1000) as Box);
    }
    drag.current = null;
    setDraft(null);
  };

  const shown = draft ?? box;
  return (
    <div
      ref={ref}
      className={`region-editor ${disabled ? 'disabled' : ''}`}
      onPointerDown={(e) => down(e, 'draw')}
      onPointerMove={move}
      onPointerUp={up}
    >
      <img src={src} alt="" draggable={false} />
      {shown && (
        <div
          className="region-box"
          style={{
            left: `${shown[0] * 100}%`,
            top: `${shown[1] * 100}%`,
            width: `${(shown[2] - shown[0]) * 100}%`,
            height: `${(shown[3] - shown[1]) * 100}%`,
          }}
          onPointerDown={(e) => down(e, 'move')}
        >
          <div className="handle" onPointerDown={(e) => down(e, 'resize')} />
        </div>
      )}
      {!shown && <div className="region-hint">No region yet. Drag to draw one.</div>}
    </div>
  );
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));
