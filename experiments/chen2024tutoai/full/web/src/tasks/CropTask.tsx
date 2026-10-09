// P4.5 [human modify]: object_regions_1 -> object_regions_2 (drag a new box on the chosen frame)
import { useRef, useState } from 'react';
import { getState, setState, useAppState } from '../store';
import { regionFor, recropObjectImages, selectObjectImage } from '../review';
import { DEFAULT_BOX } from '../lib/frames';
import { BoxOverlay } from './BoxOverlay';
import type { Box } from '../types';

export function CropTask() {
  const s = useAppState();
  const objects = (s.objects_2 ?? []).filter((o) => s.object_images_1[o.id]);
  const [sel, setSel] = useState<string | null>(objects[0]?.id ?? null);
  const current = objects.find((o) => o.id === sel) ?? objects[0];
  const img = current ? s.object_images_1[current.id] : null;
  const frame = img ? s.frames[img.frameKey] : null;
  const box = current && img ? regionFor(current.id, img.frameKey) ?? DEFAULT_BOX : null;

  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; box: Box } | null>(null);

  const pt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const commit = async (b: Box) => {
    if (!current || !img) return;
    if (b.w < 0.01 || b.h < 0.01) return;
    const regs = structuredClone(getState().object_regions_2 ?? {});
    regs[current.id] = { ...(regs[current.id] ?? {}), [img.frameKey]: { ...b, score: null } };
    setState({ object_regions_2: regs });
    await selectObjectImage(current.id, img.frameKey);
  };
  const resetOne = async () => {
    if (!current || !img) return;
    const regs = structuredClone(getState().object_regions_2 ?? {});
    regs[current.id] = { ...(regs[current.id] ?? {}), [img.frameKey]: getState().object_regions_1?.[current.id]?.[img.frameKey] ?? null };
    setState({ object_regions_2: regs });
    await recropObjectImages();
  };

  if (!objects.length) return <p className="muted">No object images chosen yet. Go back to “Choose object images”.</p>;

  return (
    <div className="crop-task">
      <div className="crop-list">
        {objects.map((o) => (
          <button key={o.id} className={'crop-item' + (o.id === current?.id ? ' selected' : '')} onClick={() => setSel(o.id)}>
            <img src={s.object_images_1[o.id].dataUrl} alt="" /> {o.name}
          </button>
        ))}
      </div>
      <div className="crop-main">
        <p className="muted">Drag on the frame to draw a tight box around <strong>{current?.name}</strong>.</p>
        {frame && box && (
          <div
            ref={ref}
            className="crop-canvas"
            onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); const p = pt(e); setDrag({ x0: p.x, y0: p.y, box: { x: p.x, y: p.y, w: 0, h: 0 } }); }}
            onPointerMove={(e) => { if (!drag) return; const p = pt(e); setDrag({ ...drag, box: { x: Math.min(drag.x0, p.x), y: Math.min(drag.y0, p.y), w: Math.abs(p.x - drag.x0), h: Math.abs(p.y - drag.y0) } }); }}
            onPointerUp={() => { if (drag) void commit(drag.box); setDrag(null); }}
          >
            <img src={frame.dataUrl} alt="" draggable={false} />
            <BoxOverlay box={drag?.box ?? box} className={drag ? 'drawing' : ''} />
          </div>
        )}
        <div className="row">
          {img && <img className="crop-preview" src={img.dataUrl} alt="" />}
          <button onClick={resetOne}>Reset to detector box</button>
        </div>
      </div>
    </div>
  );
}
