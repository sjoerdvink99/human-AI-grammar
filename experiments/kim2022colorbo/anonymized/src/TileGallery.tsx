// r13* — the gallery of component tiles. Entry point of process 3 (retype) and process 4 (split).
import { useEffect, useRef, useState } from 'react';
import { Box, CLASSES, ComponentClass, MatchScores, Tile } from '../shared/types';
import { SplitResult } from '../shared/pipeline';
import { widgetHtml } from '../shared/execute';
import { drawMask } from './canvasUtil';
import { CLASS_COLORS } from './colors';

export interface TileEdit {
  retype?: Tile; // r16
  split?: { parts: Tile[]; result: SplitResult }; // r18*, r19
}

interface Props {
  tiles: Tile[];
  scores: MatchScores[];
  edits: Record<string, TileEdit>;
  highlight: string | null;
  onHover: (id: string | null) => void;
  onRetype: (tileId: string, cls: ComponentClass) => void; // process 3: [human select] -> r15
  onSplit: (tileId: string, box: Box) => void; // process 4: [human select] -> r17
  onReset: (tileId: string) => void;
}

export function TileGallery(props: Props) {
  if (props.tiles.length === 0) return <p className="muted">No elements were recognized. Draw more clearly or lower the noise and try again.</p>;
  return (
    <div className="tiles">
      {props.tiles.map((t) => (
        <TileCard key={t.id} tile={t} {...props} />
      ))}
    </div>
  );
}

const CROP_MAX_W = 220;
const CROP_MAX_H = 110;

function TileCard({ tile, scores, edits, highlight, onHover, onRetype, onSplit, onReset }: Props & { tile: Tile }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [region, setRegion] = useState<Box | null>(null); // r17 (in crop coords) before commit
  const scale = Math.min(CROP_MAX_W / tile.box.w, CROP_MAX_H / tile.box.h, 3);
  const edit = edits[tile.id];
  const current = edit?.retype ?? tile;
  const s = scores.find((x) => x.elementId === tile.elementId);

  useEffect(() => {
    drawMask(canvasRef.current!, tile.crop, [40, 40, 40], [252, 252, 250]);
  }, [tile]);

  const local = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(tile.box.w, ((e.clientX - r.left) / r.width) * tile.box.w)),
      y: Math.max(0, Math.min(tile.box.h, ((e.clientY - r.top) / r.height) * tile.box.h)),
    };
  };
  const finish = () => {
    if (!drag) return;
    const x = Math.round(Math.min(drag.x0, drag.x1));
    const y = Math.round(Math.min(drag.y0, drag.y1));
    const w = Math.round(Math.abs(drag.x1 - drag.x0));
    const h = Math.round(Math.abs(drag.y1 - drag.y0));
    setRegion(w > 4 && h > 4 ? { x, y, w, h } : null);
    setDrag(null);
  };
  const shown = drag
    ? { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) }
    : region;
  const kept = new Set(edit?.split?.result.parts.map((p) => p.id));

  return (
    <div
      className={`tile ${highlight === tile.id ? 'hl' : ''}`}
      style={{ borderTopColor: CLASS_COLORS[current.cls] }}
      onMouseEnter={() => onHover(tile.id)}
      onMouseLeave={() => onHover(null)}
    >
      <div className="tile-head">
        <strong>#{tile.elementId}</strong>
        {/* process 3: [human select] -> r15 (selection categorical) */}
        <select
          value={current.cls}
          onChange={(e) => onRetype(tile.id, e.target.value as ComponentClass)}
          style={{ color: CLASS_COLORS[current.cls] }}
          title="Change the component type"
        >
          {CLASSES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <span className="muted small">{edit?.retype ? 'edited' : `${Math.round(tile.confidence * 100)}%`}</span>
        {edit && <button className="link" onClick={() => onReset(tile.id)}>reset</button>}
      </div>

      {/* sketch crop; drag to select a region for process 4 */}
      <div className="crop" style={{ width: tile.box.w * scale, height: tile.box.h * scale }}>
        <canvas
          ref={canvasRef}
          style={{ width: tile.box.w * scale, height: tile.box.h * scale }}
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture(e.pointerId);
            const p = local(e);
            setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
          }}
          onPointerMove={(e) => drag && setDrag({ ...drag, ...{ x1: local(e).x, y1: local(e).y } })}
          onPointerUp={finish}
        />
        {shown && (
          <div className="region" style={{ left: shown.x * scale, top: shown.y * scale, width: shown.w * scale, height: shown.h * scale }} />
        )}
        {edit?.split?.parts.map((p) => (
          <div
            key={p.id}
            className={`part ${kept.has(p.id) ? 'kept' : 'dropped'}`}
            style={{
              left: (p.box.x - tile.box.x) * scale,
              top: (p.box.y - tile.box.y) * scale,
              width: p.box.w * scale,
              height: p.box.h * scale,
            }}
          />
        ))}
      </div>

      <div className="tile-actions">
        <button
          onClick={() => {
            const r = region ?? { x: 0, y: 0, w: tile.box.w, h: tile.box.h };
            onSplit(tile.id, { x: tile.box.x + r.x, y: tile.box.y + r.y, w: r.w, h: r.h });
            setRegion(null);
          }}
          title="Split the element (or the dragged region) into separate parts"
        >
          ✂ Split {region ? 'region' : 'element'}
        </button>
        {edit?.split && (
          <span className="muted small">
            {edit.split.parts.length} parts found, {edit.split.result.parts.length} kept
          </span>
        )}
      </div>

      {s && (
        <div className="scores" title="Match scores from the model (r11)">
          {CLASSES.map((c) => (
            <div key={c} className="score">
              <span>{c}</span>
              <div className="bar"><div style={{ width: `${s.scores[c] * 100}%`, background: CLASS_COLORS[c] }} /></div>
            </div>
          ))}
        </div>
      )}

      <div className="widget-preview" title="Rendered component (r13 / r16 / r19)">
        {(edit?.split?.result.parts.length ? edit.split.result.parts : [current]).map((p, i) => (
          <WidgetPreview key={p.id} tile={p} index={i} />
        ))}
      </div>
    </div>
  );
}

function WidgetPreview({ tile, index }: { tile: Tile; index: number }) {
  const s = Math.min(1, 220 / tile.box.w, 60 / tile.box.h);
  return (
    <div style={{ width: tile.box.w * s, height: tile.box.h * s, overflow: 'hidden' }}>
      <div
        style={{ transform: `scale(${s})`, transformOrigin: 'top left', width: tile.box.w, height: tile.box.h, display: 'flex', alignItems: 'center' }}
        dangerouslySetInnerHTML={{ __html: widgetHtml(tile, index) }}
      />
    </div>
  );
}
