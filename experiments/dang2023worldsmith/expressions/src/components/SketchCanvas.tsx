// [human generate] of sketch_1 / sketch_2: free-hand strokes, optionally over an existing tile.
import { useRef, useState } from 'react';
import { svgDataUrl } from '../shared/svg.ts';
import { TILE, type Stroke } from '../shared/types.ts';

export function toTileCoords(e: { clientX: number; clientY: number }, el: Element): [number, number] {
  const b = el.getBoundingClientRect();
  return [((e.clientX - b.left) / b.width) * TILE, ((e.clientY - b.top) / b.height) * TILE];
}

const SWATCHES = ['#2b2b2b', '#ffffff', '#3b7d3a', '#7cc35b', '#3b6fd8', '#8fd3ff', '#8a5a2b', '#d9c38c', '#9a9a9a', '#e0472f', '#f2c230', '#9b59b6'];

interface Props {
  strokes: Stroke[];
  onChange: (s: Stroke[]) => void;
  background?: string; // svg of the tile being sketched over
}

export function SketchCanvas({ strokes, onChange, background }: Props) {
  const [color, setColor] = useState(SWATCHES[2]);
  const [width, setWidth] = useState(14);
  const [drawing, setDrawing] = useState<Stroke | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    setDrawing({ color, width, points: [toTileCoords(e, ref.current!)] });
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing) return;
    setDrawing({ ...drawing, points: [...drawing.points, toTileCoords(e, ref.current!)] });
  };
  const up = () => {
    if (drawing && drawing.points.length) onChange([...strokes, drawing]);
    setDrawing(null);
  };

  const all = drawing ? [...strokes, drawing] : strokes;
  return (
    <div className="sketch">
      <div className="toolbar">
        {SWATCHES.map((c) => (
          <button
            key={c}
            className={`swatch ${c === color ? 'on' : ''}`}
            style={{ background: c }}
            onClick={() => setColor(c)}
            title={c}
          />
        ))}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Custom colour" />
        <label className="small">
          Brush {width}
          <input type="range" min={2} max={60} value={width} onChange={(e) => setWidth(+e.target.value)} />
        </label>
        <button onClick={() => onChange(strokes.slice(0, -1))} disabled={!strokes.length}>
          Undo
        </button>
        <button onClick={() => onChange([])} disabled={!strokes.length}>
          Clear
        </button>
      </div>
      <div className="stage">
        {background ? <img src={svgDataUrl(background)} alt="tile" /> : <div className="paper" />}
        <svg
          ref={ref}
          viewBox={`0 0 ${TILE} ${TILE}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
        >
          {all.map((s, i) => (
            <polyline
              key={i}
              points={s.points.map((p) => p.join(',')).join(' ')}
              stroke={s.color}
              strokeWidth={s.width}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
