// P8: [human compose] asset onto tile → composite_canvas_1; [human select] asset_border_1 (ring around the asset).
import { useRef, useState } from 'react';
import { svgDataUrl } from '../shared/svg.ts';
import { TILE, type Asset, type Placement } from '../shared/types.ts';
import { toTileCoords } from './SketchCanvas.tsx';

interface Props {
  tileSvg: string;
  assets: Asset[];
  placement: Placement | null;
  onPlacement: (p: Placement | null) => void;
  border: number;
  onBorder: (b: number) => void;
}

export function AssetComposer({ tileSvg, assets, placement, onPlacement, border, onBorder }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ mode: 'move' | 'resize'; dx: number; dy: number } | null>(null);
  const asset = placement ? assets.find((a) => a.id === placement.assetId) : undefined;

  const down = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (!placement) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const [x, y] = toTileCoords(e, ref.current!);
    setDrag({ mode, dx: x - placement.x, dy: y - placement.y });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag || !placement) return;
    const [x, y] = toTileCoords(e, ref.current!);
    if (drag.mode === 'move') onPlacement({ ...placement, x: Math.round(x - drag.dx), y: Math.round(y - drag.dy) });
    else onPlacement({ ...placement, size: Math.max(32, Math.round(Math.max(x - placement.x, y - placement.y))) });
  };

  return (
    <div className="composer">
      <div className="stage">
        <img src={svgDataUrl(tileSvg)} alt="tile" />
        <svg ref={ref} viewBox={`0 0 ${TILE} ${TILE}`} onPointerMove={move} onPointerUp={() => setDrag(null)}>
          {placement && asset && (
            <>
              {/* asset_border_1: ring of `border` units on both sides of the asset edge */}
              <rect
                x={placement.x}
                y={placement.y}
                width={placement.size}
                height={placement.size}
                fill="none"
                stroke="#ffd54f"
                strokeOpacity={0.35}
                strokeWidth={border * 2}
                pointerEvents="none"
              />
              <image href={svgDataUrl(asset.svg)} x={placement.x} y={placement.y} width={placement.size} height={placement.size} onPointerDown={down('move')} style={{ cursor: 'move' }} />
              <rect x={placement.x} y={placement.y} width={placement.size} height={placement.size} fill="none" stroke="#fff" strokeDasharray="6 4" pointerEvents="none" />
              <rect x={placement.x + placement.size - 10} y={placement.y + placement.size - 10} width={20} height={20} fill="#fff" stroke="#333" onPointerDown={down('resize')} style={{ cursor: 'nwse-resize' }} />
            </>
          )}
        </svg>
      </div>
      <div className="side">
        <p className="hint">Pick an asset, drag it onto the tile, resize with the corner handle, then set the blend border.</p>
        <div className="asset-pick">
          {assets.length === 0 && <span className="small">No assets yet — create them in the History tab.</span>}
          {assets.map((a) => (
            <button
              key={a.id}
              className={`thumb-btn ${placement?.assetId === a.id ? 'on' : ''}`}
              title={a.prompt}
              onClick={() => onPlacement({ assetId: a.id, x: placement?.x ?? 160, y: placement?.y ?? 160, size: placement?.size ?? 192 })}
            >
              <img className="checker" src={svgDataUrl(a.svg)} alt={a.prompt} />
            </button>
          ))}
        </div>
        {placement && (
          <label className="small">
            Asset border (blend zone): {border}px
            <input type="range" min={8} max={96} value={border} onChange={(e) => onBorder(+e.target.value)} />
          </label>
        )}
        {placement && (
          <button className="ghost" onClick={() => onPlacement(null)}>
            Remove asset
          </button>
        )}
      </div>
    </div>
  );
}
