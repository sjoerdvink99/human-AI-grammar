import { useRef, useState } from 'react';
import type { Layout, ObjectTemplate, PlacedObject } from '../../shared/types.ts';
import { PALETTE } from './palette.ts';

interface Props {
  layout: Layout;
  onChange: (l: Layout) => void;
}

type Drag = { mode: 'move' | 'resize'; startX: number; startY: number; orig: PlacedObject };

let counter = 0;
const newId = () => `o${Date.now().toString(36)}${(counter++).toString(36)}`;

/** human compose (P1) / human modify (P4): place, move, resize, relabel and delete objects on the layout r2. */
export function LayoutCanvas({ layout, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const toLayout = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * layout.width, y: ((clientY - r.top) / r.height) * layout.height };
  };

  const clamp = (x: number, y: number, w: number, h: number) => ({
    x: Math.round(Math.max(0, Math.min(layout.width - w, x))),
    y: Math.round(Math.max(0, Math.min(layout.height - h, y))),
  });

  const add = (t: ObjectTemplate, cx?: number, cy?: number) => {
    const w = Math.min(t.w, layout.width);
    const h = Math.min(t.h, layout.height);
    const x = cx === undefined ? (layout.width - w) / 2 : cx - w / 2;
    const y = cy === undefined ? (layout.height - h) / 2 : cy - h / 2;
    const o: PlacedObject = { id: newId(), kind: t.kind, label: t.label, color: t.color, w, h, ...clamp(x, y, w, h) };
    onChange({ ...layout, objects: [...layout.objects, o] });
    setSelected(o.id);
  };

  const update = (id: string, patch: Partial<PlacedObject>) =>
    onChange({ ...layout, objects: layout.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) });

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = toLayout(e.clientX, e.clientY);
    const dx = p.x - drag.startX;
    const dy = p.y - drag.startY;
    const o = drag.orig;
    if (drag.mode === 'move') update(o.id, clamp(o.x + dx, o.y + dy, o.w, o.h));
    else
      update(o.id, {
        w: Math.round(Math.max(20, Math.min(layout.width - o.x, o.w + dx))),
        h: Math.round(Math.max(20, Math.min(layout.height - o.y, o.h + dy))),
      });
  };

  const sel = layout.objects.find((o) => o.id === selected);
  const reorder = (front: boolean) => {
    if (!sel) return;
    const rest = layout.objects.filter((o) => o.id !== sel.id);
    onChange({ ...layout, objects: front ? [...rest, sel] : [sel, ...rest] });
  };

  return (
    <div className="layout-editor">
      <div className="palette" aria-label="Object palette (r1*)">
        {PALETTE.map((t) => (
          <button
            key={t.kind + t.label}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', t.kind + '|' + t.label)}
            onClick={() => add(t)}
            title="Click or drag onto the canvas"
          >
            <span className="swatch" style={{ background: t.color }} />
            {t.label}
          </button>
        ))}
      </div>
      <svg
        ref={svgRef}
        className="layout-canvas"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        onPointerMove={onMove}
        onPointerUp={() => setDrag(null)}
        onPointerLeave={() => setDrag(null)}
        onPointerDown={(e) => {
          if (e.target === svgRef.current || (e.target as Element).classList.contains('bg')) setSelected(null);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const [kind, label] = e.dataTransfer.getData('text/plain').split('|');
          const t = PALETTE.find((p) => p.kind === kind && p.label === label);
          if (t) {
            const p = toLayout(e.clientX, e.clientY);
            add(t, p.x, p.y);
          }
        }}
      >
        <rect className="bg" width={layout.width} height={layout.height} fill="#fff" />
        {layout.objects.map((o) => (
          <g key={o.id}>
            <rect
              x={o.x}
              y={o.y}
              width={o.w}
              height={o.h}
              fill={o.color}
              fillOpacity={0.45}
              stroke={o.id === selected ? '#111' : o.color}
              strokeWidth={o.id === selected ? 3 : 2}
              rx={4}
              style={{ cursor: 'move' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setSelected(o.id);
                const p = toLayout(e.clientX, e.clientY);
                setDrag({ mode: 'move', startX: p.x, startY: p.y, orig: o });
              }}
            />
            <text x={o.x + o.w / 2} y={o.y + o.h / 2} textAnchor="middle" dominantBaseline="middle" fontSize={14} pointerEvents="none">
              {o.label}
            </text>
            {o.id === selected && (
              <rect
                x={o.x + o.w - 10}
                y={o.y + o.h - 10}
                width={14}
                height={14}
                fill="#111"
                style={{ cursor: 'nwse-resize' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const p = toLayout(e.clientX, e.clientY);
                  setDrag({ mode: 'resize', startX: p.x, startY: p.y, orig: o });
                }}
              />
            )}
          </g>
        ))}
      </svg>
      {sel ? (
        <div className="object-props">
          <label>
            Label <input value={sel.label} onChange={(e) => update(sel.id, { label: e.target.value })} />
          </label>
          <button onClick={() => reorder(true)}>Bring to front</button>
          <button onClick={() => reorder(false)}>Send to back</button>
          <button
            className="danger"
            onClick={() => {
              onChange({ ...layout, objects: layout.objects.filter((o) => o.id !== sel.id) });
              setSelected(null);
            }}
          >
            Delete
          </button>
        </div>
      ) : (
        <div className="object-props muted small">Click or drag items from the palette. Select a box to move, resize (corner), relabel or delete it.</div>
      )}
    </div>
  );
}
