// P4: [human specify] region_descriptions_1* then [human select] regions_1* (one rectangle per description).
import { useRef, useState } from 'react';
import { svgDataUrl } from '../shared/svg.ts';
import { regionsToMasks } from '../shared/tools.ts';
import { TILE, type RegionSpec } from '../shared/types.ts';
import { toTileCoords } from './SketchCanvas.tsx';

export const REGION_COLORS = ['#ff5c5c', '#4fc3f7', '#ffd54f', '#81c784', '#ba68c8', '#ff8a65'];

interface Props {
  tileSvg: string;
  regions: RegionSpec[];
  onChange: (r: RegionSpec[]) => void;
}

export function RegionEditor({ tileSvg, regions, onChange }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  const update = (i: number, patch: Partial<RegionSpec>) => onChange(regions.map((g, j) => (j === i ? { ...g, ...patch } : g)));

  const down = (e: React.PointerEvent) => {
    if (active === null) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const [x, y] = toTileCoords(e, ref.current!);
    setDrag({ x0: x, y0: y, x1: x, y1: y });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const [x, y] = toTileCoords(e, ref.current!);
    setDrag({ ...drag, x1: x, y1: y });
  };
  const up = () => {
    if (drag && active !== null) {
      const rect = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
      if (rect.w > 4 && rect.h > 4) {
        update(active, { rect });
        // move on to the next description still lacking a region
        const next = regions.findIndex((g, j) => j !== active && !g.rect);
        setActive(next >= 0 ? next : null);
      }
    }
    setDrag(null);
  };

  const masks = regionsToMasks(regions);
  return (
    <div className="regions">
      <div className="stage" style={{ cursor: active !== null ? 'crosshair' : 'default' }}>
        <img src={svgDataUrl(tileSvg)} alt="tile" />
        <svg ref={ref} viewBox={`0 0 ${TILE} ${TILE}`} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
          {regions.map((g, i) =>
            g.rect ? (
              <g key={i}>
                <rect {...rectProps(g.rect)} fill={REGION_COLORS[i % 6] + '33'} stroke={REGION_COLORS[i % 6]} strokeWidth={3} strokeDasharray={i === active ? '8 6' : undefined} />
                <text x={g.rect.x + 8} y={g.rect.y + 26} fill={REGION_COLORS[i % 6]} fontSize={24} fontWeight={700}>
                  {i + 1}
                </text>
              </g>
            ) : null,
          )}
          {drag && <rect {...rectProps({ x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) })} fill="#fff3" stroke="#fff" strokeWidth={2} />}
        </svg>
      </div>
      <div className="region-list">
        <p className="hint">1. Describe what each region should become. 2. Click “Select region” and drag a rectangle on the tile.</p>
        {regions.map((g, i) => (
          <div key={i} className={`region-row ${i === active ? 'on' : ''}`}>
            <span className="dot" style={{ background: REGION_COLORS[i % 6] }}>
              {i + 1}
            </span>
            <input value={g.description} placeholder="e.g. a small wooden bridge" onChange={(e) => update(i, { description: e.target.value })} />
            <button onClick={() => setActive(i === active ? null : i)} className={g.rect ? '' : 'primary'}>
              {i === active ? 'Drawing…' : g.rect ? 'Reselect' : 'Select region'}
            </button>
            <button className="ghost" onClick={() => (onChange(regions.filter((_, j) => j !== i)), setActive(null))}>
              ✕
            </button>
          </div>
        ))}
        <button onClick={() => (onChange([...regions, { description: '', rect: null }]), setActive(regions.length))}>+ Add region description</button>
        {masks.length > 0 && (
          <div className="masks">
            <span className="small">Region masks (tool translate):</span>
            {masks.map((m, i) => (
              <img key={i} src={svgDataUrl(m.svg)} alt={`mask ${i + 1}`} title={m.rects[0].label} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const rectProps = (q: { x: number; y: number; w: number; h: number }) => ({ x: q.x, y: q.y, width: q.w, height: q.h });
