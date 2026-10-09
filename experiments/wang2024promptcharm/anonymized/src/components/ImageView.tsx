import { useRef, useState } from 'react';
import { svgDataUrl } from '../lib/attention';
import type { HistoryRecord, Region } from '../types';

const SIZE = 512;

/** Main view of r3 (or r32 overlay) and process 8: human select (r40 region) + human specify (r41) -> model_3 modify. */
export function ImageView({ current, overlay, onEdit, busy }: { current?: HistoryRecord; overlay: string | null; onEdit: (r: Region, instr: string) => void; busy: boolean }) {
  const [editing, setEditing] = useState(false);
  const [region, setRegion] = useState<Region | null>(null); // r40
  const [instruction, setInstruction] = useState(''); // r41
  const drag = useRef<{ x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  if (!current) {
    return (
      <div className="panel image-view empty">
        <p>Describe an idea on the left and press <strong>Refine prompt &amp; generate</strong>.</p>
      </div>
    );
  }

  const toImage = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(SIZE, ((e.clientX - r.left) / r.width) * SIZE)),
      y: Math.max(0, Math.min(SIZE, ((e.clientY - r.top) / r.height) * SIZE)),
    };
  };
  const down = (e: React.PointerEvent) => {
    if (!editing) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = toImage(e);
    setRegion({ ...drag.current, w: 0, h: 0 });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const p = toImage(e);
    const s = drag.current;
    setRegion({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = () => {
    drag.current = null;
    if (region && (region.w < 8 || region.h < 8)) setRegion(null);
  };

  const submit = () => {
    if (!region || !instruction.trim()) return;
    onEdit(region, instruction.trim());
    setEditing(false);
    setRegion(null);
    setInstruction('');
  };

  return (
    <div className="panel image-view">
      <div className="row between">
        <h2>
          v{current.version} <span className="muted">· {current.origin} · seed {current.seed}</span>
        </h2>
        <button className={editing ? 'active' : ''} onClick={() => { setEditing((v) => !v); setRegion(null); }}>
          {editing ? 'Cancel region edit' : 'Edit a region'}
        </button>
      </div>
      <div ref={box} className={`canvas ${editing ? 'editing' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        <img src={overlay ?? svgDataUrl(current.svg)} alt={current.prompt} draggable={false} />
        {region && (
          <div className="region" style={{ left: `${(region.x / SIZE) * 100}%`, top: `${(region.y / SIZE) * 100}%`, width: `${(region.w / SIZE) * 100}%`, height: `${(region.h / SIZE) * 100}%` }} />
        )}
      </div>
      {current.note && <p className="hint">Region edit: “{current.note}”</p>}
      {editing && (
        <div className="row">
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={region ? 'What should change in the selected region?' : 'Drag a rectangle on the image first'}
            disabled={!region}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          <button className="primary" disabled={busy || !region || !instruction.trim()} onClick={submit}>Apply</button>
        </div>
      )}
    </div>
  );
}
