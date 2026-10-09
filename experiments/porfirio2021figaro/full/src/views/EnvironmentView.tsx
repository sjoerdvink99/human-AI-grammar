// Process 1 — Draw Environment. The demonstrator draws and names regions/objects on a tablet;
// [tool_1 translate] projects the layout onto the tabletop.
import { useEffect, useRef, useState } from "react";
import type { Layout, LayoutItem, ProjectedLayout } from "../../shared/types.ts";
import { drawLayout, layoutHash } from "../tools/projection.ts";

interface Props {
  layout: Layout;
  setLayout: (l: Layout) => void;
  projected: ProjectedLayout | null;
  onProject: () => void;
}

type Drag = { mode: "create"; x0: number; y0: number; id: string } | { mode: "move"; id: string; dx: number; dy: number };

export function EnvironmentView({ layout, setLayout, projected, onProject }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [kind, setKind] = useState<LayoutItem["kind"]>("region");
  const [selected, setSelected] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const stale = !projected || projected.layoutHash !== layoutHash(layout);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawLayout(ctx, layout, { projector: false, selectedId: selected });
  });

  const pt = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) * layout.width) / r.width), y: Math.round(((e.clientY - r.top) * layout.height) / r.height) };
  };
  const itemAt = (x: number, y: number) =>
    [...layout.items].reverse().sort((a, b) => a.w * a.h - b.w * b.h).find((i) => x >= i.x && x <= i.x + i.w && y >= i.y && y <= i.y + i.h);
  const update = (id: string, patch: Partial<LayoutItem>) =>
    setLayout({ ...layout, items: layout.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });

  return (
    <div className="view two-col">
      <section>
        <h2>1 · Draw the environment <span className="sub">tablet</span></h2>
        <div className="toolbar">
          <span>Draw:</span>
          <button className={kind === "region" ? "on" : ""} onClick={() => setKind("region")}>Region</button>
          <button className={kind === "object" ? "on" : ""} onClick={() => setKind("object")}>Object</button>
          <span className="hint">Drag on empty space to draw · drag a shape to move it · click to select and name it</span>
        </div>
        <canvas
          ref={canvasRef}
          className="tablet"
          width={layout.width}
          height={layout.height}
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            const p = pt(e);
            const hit = itemAt(p.x, p.y);
            if (hit && !e.shiftKey) {
              setSelected(hit.id);
              drag.current = { mode: "move", id: hit.id, dx: p.x - hit.x, dy: p.y - hit.y };
            } else {
              const id = crypto.randomUUID().slice(0, 8);
              const n = layout.items.filter((i) => i.kind === kind).length + 1;
              setLayout({ ...layout, items: [...layout.items, { id, name: `${kind === "region" ? "area" : "object"} ${n}`, kind, x: p.x, y: p.y, w: 1, h: 1 }] });
              setSelected(id);
              drag.current = { mode: "create", x0: p.x, y0: p.y, id };
            }
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const p = pt(e);
            if (d.mode === "create") update(d.id, { x: Math.min(d.x0, p.x), y: Math.min(d.y0, p.y), w: Math.abs(p.x - d.x0), h: Math.abs(p.y - d.y0) });
            else update(d.id, { x: p.x - d.dx, y: p.y - d.dy });
          }}
          onPointerUp={() => {
            const d = drag.current;
            drag.current = null;
            if (d?.mode === "create") {
              const it = layout.items.find((i) => i.id === d.id);
              if (it && (it.w < 20 || it.h < 20)) setLayout({ ...layout, items: layout.items.filter((i) => i.id !== d.id) });
            }
          }}
        />
      </section>
      <aside>
        <h3>Regions &amp; objects</h3>
        {layout.items.length === 0 && <p className="hint">Nothing drawn yet. Draw areas such as “entrance”, “desk”, “waiting area”.</p>}
        <ul className="items">
          {layout.items.map((it) => (
            <li key={it.id} className={it.id === selected ? "sel" : ""} onClick={() => setSelected(it.id)}>
              <span className={`badge ${it.kind}`}>{it.kind}</span>
              <input value={it.name} onChange={(e) => update(it.id, { name: e.target.value })} />
              <button className="ghost" title="delete" onClick={(e) => { e.stopPropagation(); setLayout({ ...layout, items: layout.items.filter((i) => i.id !== it.id) }); }}>✕</button>
            </li>
          ))}
        </ul>
        {duplicateNames(layout) && <p className="hint warn">Names must be unique — the robot refers to regions by name.</p>}
        <button className="primary" disabled={layout.items.length === 0 || duplicateNames(layout)} onClick={onProject}>
          Project onto tabletop
        </button>
        <h3>Tabletop projection</h3>
        {projected ? (
          <>
            <img className="projection-preview" src={projected.dataUrl} alt="projected layout" />
            {stale && <p className="hint warn">The drawing changed since the last projection.</p>}
          </>
        ) : (
          <p className="hint">Not projected yet.</p>
        )}
      </aside>
    </div>
  );
}

function duplicateNames(l: Layout) {
  const names = l.items.map((i) => i.name.trim());
  return names.some((n) => !n) || new Set(names).size !== names.length;
}
