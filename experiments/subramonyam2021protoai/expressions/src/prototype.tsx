// prototype_1 (artifact spatial) rendering. Used by the editor (process 2) and by
// [tool translate] which turns prototype + each model_data row into previews_1 (process 3).
import type { CSSProperties, PointerEvent as RPointerEvent } from 'react';
import type { ProtoComponent, Prototype, Row } from './types';
import { resolveBinding } from './tools';

function componentStyle(c: ProtoComponent): CSSProperties {
  const base: CSSProperties = {
    position: 'absolute', left: c.x, top: c.y, width: c.w, height: c.h, fontSize: c.fontSize, color: c.color,
    background: c.background, overflow: 'hidden', boxSizing: 'border-box', lineHeight: 1.3,
  };
  switch (c.kind) {
    case 'heading': return { ...base, fontWeight: 700 };
    case 'badge': return { ...base, borderRadius: c.h / 2, padding: '0 6px', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'nowrap', fontWeight: 600 };
    case 'button': return { ...base, borderRadius: 8, padding: '0 6px', display: 'flex', alignItems: 'center', justifyContent: 'center', whiteSpace: 'nowrap', fontWeight: 600 };
    case 'box': return { ...base, borderRadius: 10, padding: 6 };
    default: return { ...base, padding: 2 };
  }
}

export function ComponentBody({ c, row }: { c: ProtoComponent; row?: Row }) {
  const text = resolveBinding(c, row);
  if (c.kind === 'bar') {
    const n = Math.max(0, Math.min(1, Number(text) || 0));
    return (
      <div style={{ ...componentStyle(c), background: '#e5e7eb', borderRadius: 4, padding: 0 }}>
        <div style={{ width: `${n * 100}%`, height: '100%', background: c.background === 'transparent' ? '#4f46e5' : c.background, borderRadius: 4 }} />
      </div>
    );
  }
  if (c.kind === 'list') {
    const items = text.split(/;\s*/).filter(Boolean);
    return (
      <div style={componentStyle(c)}>
        {items.map((it, i) => (
          <div key={i} style={{ display: 'inline-block', margin: '0 4px 4px 0', padding: '1px 6px', borderRadius: 8, border: `1px solid ${c.color}` }}>{it}</div>
        ))}
      </div>
    );
  }
  return <div style={componentStyle(c)}>{text}</div>;
}

interface Props {
  prototype: Prototype;
  row?: Row;
  scale?: number;
  editing?: {
    selectedId: string | null;
    onSelect: (id: string | null) => void;
    onChange: (c: ProtoComponent) => void;
  };
}

/** Renders a prototype for one data row. With `editing`, components can be moved and resized directly. */
export function PrototypeView({ prototype, row, scale = 1, editing }: Props) {
  const startDrag = (e: RPointerEvent, c: ProtoComponent, mode: 'move' | 'resize') => {
    if (!editing) return;
    e.stopPropagation();
    e.preventDefault();
    editing.onSelect(c.id);
    const sx = e.clientX, sy = e.clientY;
    const snap = (v: number) => Math.round(v / 4) * 4;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale, dy = (ev.clientY - sy) / scale;
      if (mode === 'move') {
        editing.onChange({ ...c, x: snap(Math.max(0, Math.min(prototype.width - c.w, c.x + dx))), y: snap(Math.max(0, Math.min(prototype.height - c.h, c.y + dy))) });
      } else {
        editing.onChange({ ...c, w: snap(Math.max(16, Math.min(prototype.width - c.x, c.w + dx))), h: snap(Math.max(8, Math.min(prototype.height - c.y, c.h + dy))) });
      }
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="proto-frame" style={{ width: prototype.width * scale, height: prototype.height * scale }}
      onPointerDown={() => editing?.onSelect(null)}>
      <div style={{ width: prototype.width, height: prototype.height, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }}>
        {prototype.components.map((c) => {
          const hidden = c.hideWhenEmpty && c.binding.type === 'field' && !resolveBinding(c, row);
          if (hidden && !editing) return null;
          return (
            <div key={c.id} style={{ opacity: hidden ? 0.35 : 1 }}>
              <ComponentBody c={c} row={row} />
              {editing && (
                <div className={'proto-handle' + (editing.selectedId === c.id ? ' sel' : '')}
                  style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
                  onPointerDown={(e) => startDrag(e, c, 'move')}
                  title={c.binding.type === 'field' ? `{${c.binding.field}}` : 'static text'}>
                  {editing.selectedId === c.id && <div className="resize" onPointerDown={(e) => startDrag(e, c, 'resize')} />}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
