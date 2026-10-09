// Process 9: human compose — crop layers + drawn details → composite_1, then remix with model_1.
import { useRef, useState } from 'react';
import { useStore, uid } from '../store.ts';
import { strokePath, svgToPng } from '../raster.ts';
import { runRemix } from '../processes.ts';
import { notify } from '../notify.ts';
import type { Crop, Point } from '../types.ts';

const STAGE = 512;

interface Layer {
  id: string;
  crop: Crop;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function Composer() {
  const crops = useStore((s) => s.crops);
  const removeCrop = useStore((s) => s.removeCrop);
  const close = () => useStore.getState().set('composerOpen', false);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [mode, setMode] = useState<'arrange' | 'draw'>('arrange');
  const [active, setActive] = useState<string | null>(null);
  const drag = useRef<{ kind: 'move' | 'resize' | 'draw'; id?: string; start: Point; orig?: Layer; pts?: Point[] } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<Point[] | null>(null);

  const local = (e: React.PointerEvent): Point => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const addLayer = (c: Crop) => {
    const k = 220 / Math.max(c.w, c.h);
    const n = layers.length;
    setLayers([...layers, { id: uid('layer'), crop: c, x: 40 + n * 30, y: 40 + n * 30, w: c.w * k, h: c.h * k }]);
  };

  const down = (e: React.PointerEvent) => {
    stageRef.current!.setPointerCapture(e.pointerId);
    const p = local(e);
    const t = e.target as HTMLElement;
    if (mode === 'draw') {
      drag.current = { kind: 'draw', start: p, pts: [p] };
      setLive([p]);
      return;
    }
    const id = t.dataset.layer;
    if (!id) return setActive(null);
    const l = layers.find((x) => x.id === id)!;
    setActive(id);
    setLayers([...layers.filter((x) => x.id !== id), l]); // bring to front
    drag.current = { kind: t.dataset.resize ? 'resize' : 'move', id, start: p, orig: l };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = local(e);
    if (d.kind === 'draw') {
      d.pts!.push(p);
      setLive([...d.pts!]);
      return;
    }
    const o = d.orig!;
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    setLayers((ls) =>
      ls.map((l) => {
        if (l.id !== d.id) return l;
        if (d.kind === 'move') return { ...l, x: o.x + dx, y: o.y + dy };
        const k = Math.max(0.1, (o.w + dx) / o.w);
        return { ...l, w: o.w * k, h: o.h * k };
      }),
    );
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'draw' && d.pts!.length > 1) setStrokes((s) => [...s, d.pts!]);
    setLive(null);
  };

  /** composite_1: the collage rasterized */
  const composite = async () => {
    const parts = layers.map(
      (l) => `<image href="${l.crop.png}" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" preserveAspectRatio="none"/>`,
    );
    const lines = strokes.map((s) => `<path d="${strokePath(s)}" fill="none" stroke="#222" stroke-width="3" stroke-linecap="round"/>`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STAGE} ${STAGE}" width="${STAGE}" height="${STAGE}"><rect width="100%" height="100%" fill="#fff"/>${parts.join('')}${lines.join('')}</svg>`;
    return svgToPng(svg, STAGE, STAGE, STAGE);
  };

  const generate = async () => {
    if (!layers.length && !strokes.length) return notify('Add parts or draw details first.');
    const png = await composite();
    const used = layers.map((l) => l.crop);
    close();
    runRemix(png, used).catch((e) => notify((e as Error).message));
  };

  return (
    <div className="modal-backdrop">
      <div className="modal composer">
        <header>
          <strong>Recompose &amp; remix</strong>
          <span className="muted">Click parts to add them as layers, arrange and scale them, draw connecting details, then generate.</span>
          <button onClick={close}>×</button>
        </header>
        <div className="composer-body">
          <div className="tray">
            {crops.map((c) => (
              <div key={c.id} className="tray-item">
                <img src={c.png} alt="" onClick={() => addLayer(c)} title="Add to composition" />
                <button onClick={() => removeCrop(c.id)} title="Remove from tray">
                  ×
                </button>
              </div>
            ))}
          </div>
          <div>
            <div className="row">
              <button className={mode === 'arrange' ? 'active' : ''} onClick={() => setMode('arrange')}>
                ↖ Arrange
              </button>
              <button className={mode === 'draw' ? 'active' : ''} onClick={() => setMode('draw')}>
                ✎ Draw details
              </button>
              <button disabled={!active} onClick={() => setLayers(layers.filter((l) => l.id !== active))}>
                Remove layer
              </button>
              <button disabled={!strokes.length} onClick={() => setStrokes(strokes.slice(0, -1))}>
                Undo stroke
              </button>
            </div>
            <div
              ref={stageRef}
              className={`stage ${mode}`}
              style={{ width: STAGE, height: STAGE }}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
            >
              {layers.map((l) => (
                <div key={l.id} data-layer={l.id} className={active === l.id ? 'layer active' : 'layer'} style={{ left: l.x, top: l.y, width: l.w, height: l.h }}>
                  <img src={l.crop.png} alt="" draggable={false} data-layer={l.id} />
                  {active === l.id && <div className="layer-handle" data-layer={l.id} data-resize="1" />}
                </div>
              ))}
              <svg className="stage-strokes" width={STAGE} height={STAGE}>
                {[...strokes, ...(live ? [live] : [])].map((s, k) => (
                  <path key={k} d={strokePath(s)} fill="none" stroke="#222" strokeWidth={3} strokeLinecap="round" />
                ))}
              </svg>
            </div>
          </div>
        </div>
        <footer>
          <button className="primary" onClick={generate}>
            ✦ Generate from composition
          </button>
        </footer>
      </div>
    </div>
  );
}
