import { useRef, useState } from 'react';
import type { Colormap, Preference } from '../types';
import { newId } from '../lib/adjust';
import { Gradient } from './Gradient';

const PALETTE = ['#0b1f4d', '#1f5fa8', '#3fa7d6', '#2a9d8f', '#7cc36b', '#e9d758', '#f4a259', '#e4572e', '#a4243b', '#6b3fa0', '#d77fd1', '#f2efe9', '#3a3a3a'];
const MIN_EXTENT = 0.03;

type Drag = { id: string; mode: 'move' | 'left' | 'right'; startX: number; orig: Preference };

/**
 * P1 [human specify] / P2 [human modify]: place, move, resize, recolour and remove colour blocks
 * on a shelf that spans the colormap scale (0 → 1).
 */
export function PreferenceShelf({ preferences, onChange, colormap }: { preferences: Preference[]; onChange: (p: Preference[]) => void; colormap: Colormap | null }) {
  const shelfRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [custom, setCustom] = useState('#5b8def');

  const toT = (clientX: number) => {
    const r = shelfRef.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  const update = (id: string, patch: Partial<Preference>) => onChange(preferences.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const add = (color: string, position?: number) => {
    // default position: the largest free gap on the shelf
    let pos = position;
    if (pos === undefined) {
      const xs = [0, ...preferences.map((p) => p.position).sort((a, b) => a - b), 1];
      let best = 0.5, gap = -1;
      for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] > gap) { gap = xs[i] - xs[i - 1]; best = (xs[i] + xs[i - 1]) / 2; }
      pos = preferences.length === 0 ? 0.5 : best;
    }
    const p: Preference = { id: newId(), color, position: pos, extent: 0.12 };
    onChange([...preferences, p]);
    setSelected(p.id);
  };

  const onPointerDown = (e: React.PointerEvent, p: Preference, mode: Drag['mode']) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    setSelected(p.id);
    setDrag({ id: p.id, mode, startX: toT(e.clientX), orig: p });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dt = toT(e.clientX) - drag.startX;
    const o = drag.orig;
    if (drag.mode === 'move') update(o.id, { position: Math.min(1, Math.max(0, o.position + dt)) });
    else {
      const left = o.position - o.extent / 2, right = o.position + o.extent / 2;
      const [l, r] = drag.mode === 'left' ? [Math.min(left + dt, right - MIN_EXTENT), right] : [left, Math.max(right + dt, left + MIN_EXTENT)];
      update(o.id, { position: (l + r) / 2, extent: r - l });
    }
  };

  const sel = preferences.find((p) => p.id === selected) ?? null;

  return (
    <div className="shelf-wrap">
      <div className="palette">
        <span className="hint">Drag a colour onto the shelf (or click to add):</span>
        {PALETTE.map((c) => (
          <button
            key={c}
            className="swatch"
            style={{ background: c }}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/x-color', c)}
            onClick={() => add(c)}
            aria-label={`add ${c}`}
            title={c}
          />
        ))}
        <label className="custom" title="Custom colour">
          <input type="color" value={custom} onChange={(e) => setCustom(e.target.value)} />
          <button
            className="swatch"
            style={{ background: custom }}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/x-color', custom)}
            onClick={() => add(custom)}
            aria-label="add custom colour"
          />
        </label>
      </div>

      <div
        ref={shelfRef}
        className="shelf"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const c = e.dataTransfer.getData('text/x-color');
          if (c) add(c, toT(e.clientX));
        }}
        onDoubleClick={(e) => add(custom, toT(e.clientX))}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDrag(null)}
        onPointerDown={() => setSelected(null)}
      >
        {preferences.length === 0 && <span className="shelf-empty">empty shelf — drop colours here at the positions you want them</span>}
        {preferences.map((p) => (
          <div
            key={p.id}
            className={`block ${p.id === selected ? 'sel' : ''}`}
            style={{ left: `${(p.position - p.extent / 2) * 100}%`, width: `${p.extent * 100}%`, background: p.color }}
            onPointerDown={(e) => onPointerDown(e, p, 'move')}
            title={`${p.color} at ${Math.round(p.position * 100)}%`}
          >
            <span className="handle l" onPointerDown={(e) => onPointerDown(e, p, 'left')} />
            <span className="handle r" onPointerDown={(e) => onPointerDown(e, p, 'right')} />
          </div>
        ))}
      </div>
      {colormap && <Gradient colormap={colormap} height={10} className="shelf-ref" />}
      <div className="scale"><span>0</span><span>0.25</span><span>0.5</span><span>0.75</span><span>1</span></div>

      {sel && (
        <div className="block-editor">
          <span className="chip" style={{ background: sel.color }} />
          <label>colour <input type="color" value={sel.color} onChange={(e) => update(sel.id, { color: e.target.value })} /></label>
          <label>position <input type="number" min={0} max={1} step={0.01} value={sel.position.toFixed(2)} onChange={(e) => update(sel.id, { position: Math.min(1, Math.max(0, Number(e.target.value))) })} /></label>
          <label>extent <input type="number" min={MIN_EXTENT} max={1} step={0.01} value={sel.extent.toFixed(2)} onChange={(e) => update(sel.id, { extent: Math.min(1, Math.max(MIN_EXTENT, Number(e.target.value))) })} /></label>
          <button onClick={() => { onChange(preferences.filter((p) => p.id !== sel.id)); setSelected(null); }}>Remove</button>
        </div>
      )}
      {preferences.length > 0 && !sel && (
        <div className="block-editor muted">
          {preferences.length} block{preferences.length > 1 ? 's' : ''}. Click a block to recolour or remove it; drag its body to move, its edges to resize.
          <button className="link" onClick={() => onChange([])}>clear shelf</button>
        </div>
      )}
    </div>
  );
}
