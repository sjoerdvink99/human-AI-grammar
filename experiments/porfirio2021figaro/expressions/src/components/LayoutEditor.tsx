import { useRef, useState } from 'react';
import type { Figurine, Layout, Region } from '../types';
import { Tabletop, svgPoint } from './Tabletop';
import { uid } from '../pipeline/geometry';

const COLORS = ['#4fd1c5', '#f6ad55', '#90cdf4', '#f687b3', '#b794f4', '#9ae6b4', '#faf089'];

/** Edits layout_1 directly on the table; projected_layout_1 updates live. */
export function LayoutEditor({
  layout,
  projected,
  onChange,
}: {
  layout: Layout;
  projected: string;
  onChange: (l: Layout) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; dx: number; dy: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const update = (id: string, patch: Partial<Region>) =>
    onChange({ ...layout, regions: layout.regions.map((r) => (r.id === id ? { ...r, ...patch } : r)) });

  const addRegion = () => {
    const r: Region = {
      id: uid('reg'),
      name: `region ${layout.regions.length + 1}`,
      x: 40 + 20 * layout.regions.length,
      y: 40 + 20 * layout.regions.length,
      w: 160,
      h: 110,
      color: COLORS[layout.regions.length % COLORS.length],
    };
    onChange({ ...layout, regions: [...layout.regions, r] });
    setSelected(r.id);
  };

  return (
    <div className="split">
      <div className="table-col">
        <Tabletop
          layout={layout}
          projected={projected}
          svgRef={svgRef}
          draggable
          figurines={{ human: { p: layout.start.human, badge: 'start' }, robot: { p: layout.start.robot, badge: 'start' } }}
          onFigurineMove={(fig: Figurine, p) => onChange({ ...layout, start: { ...layout.start, [fig]: p } })}
          under={
            <g
              onPointerMove={(e) => {
                const d = drag.current;
                if (!d) return;
                const p = svgPoint(svgRef.current, e);
                const r = layout.regions.find((x) => x.id === d.id)!;
                if (d.mode === 'move') update(d.id, { x: Math.round(p.x - d.dx), y: Math.round(p.y - d.dy) });
                else update(d.id, { w: Math.max(40, Math.round(p.x - r.x)), h: Math.max(30, Math.round(p.y - r.y)) });
              }}
              onPointerUp={() => (drag.current = null)}
            >
              {layout.regions.map((r) => (
                <g key={r.id}>
                  <rect
                    className={`region-handle ${selected === r.id ? 'selected' : ''}`}
                    x={r.x}
                    y={r.y}
                    width={r.w}
                    height={r.h}
                    onPointerDown={(e) => {
                      (e.currentTarget as Element).setPointerCapture(e.pointerId);
                      const p = svgPoint(svgRef.current, e);
                      drag.current = { id: r.id, mode: 'move', dx: p.x - r.x, dy: p.y - r.y };
                      setSelected(r.id);
                    }}
                  />
                  <rect
                    className="resize-handle"
                    x={r.x + r.w - 10}
                    y={r.y + r.h - 10}
                    width={12}
                    height={12}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as Element).setPointerCapture(e.pointerId);
                      drag.current = { id: r.id, mode: 'resize', dx: 0, dy: 0 };
                      setSelected(r.id);
                    }}
                  />
                </g>
              ))}
            </g>
          }
        />
        <p className="hint">
          Drag regions to move them, drag the corner square to resize, drag H / R to set where the figurines start.
          The table shows the projected layout.
        </p>
      </div>
      <aside className="side">
        <h3>Layout</h3>
        <div className="row">
          <button onClick={addRegion}>+ Add region</button>
          <ProjectorButton projected={projected} />
        </div>
        <ul className="region-list">
          {layout.regions.map((r) => (
            <li key={r.id} className={selected === r.id ? 'selected' : ''} onClick={() => setSelected(r.id)}>
              <input type="color" value={r.color} onChange={(e) => update(r.id, { color: e.target.value })} />
              <input
                className="grow"
                value={r.name}
                onChange={(e) => update(r.id, { name: e.target.value.replace(/[^\w -]/g, '') })}
                onBlur={(e) => update(r.id, { name: uniqueName(layout, r.id, e.target.value.trim() || 'region') })}
              />
              <button
                className="ghost"
                title="Delete region"
                onClick={() => onChange({ ...layout, regions: layout.regions.filter((x) => x.id !== r.id) })}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <p className="hint">Region names become the places in the synthesized program (e.g. <code>human.move(door)</code>).</p>
      </aside>
    </div>
  );
}

function uniqueName(layout: Layout, id: string, name: string): string {
  const taken = new Set(layout.regions.filter((r) => r.id !== id).map((r) => r.name));
  if (!taken.has(name)) return name;
  let i = 2;
  while (taken.has(`${name} ${i}`)) i++;
  return `${name} ${i}`;
}

/** Opens the projected image full-window, to put on an actual projector. */
export function ProjectorButton({ projected }: { projected: string }) {
  return (
    <button
      className="ghost"
      onClick={() => {
        const w = window.open('', 'projector');
        if (!w) return;
        w.document.title = 'Projector';
        w.document.body.style.cssText = 'margin:0;background:#000;display:flex;height:100vh;align-items:center;justify-content:center';
        w.document.body.innerHTML = `<img src="${projected}" style="max-width:100%;max-height:100%">`;
      }}
    >
      Open projector view
    </button>
  );
}
