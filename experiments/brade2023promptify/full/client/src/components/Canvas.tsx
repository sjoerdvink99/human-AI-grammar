/**
 * image_canvas: zoomable, pannable canvas of the visible images (processes 9–12, 16, 17) with a minimap (process 10).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CLUSTER_COLORS, THUMB, visibleImages, type State } from '../store';
import type { Actions } from '../App';

interface Props {
  state: State;
  actions: Actions;
}

interface View {
  tx: number;
  ty: number;
  k: number;
}

const MINI_W = 180;
const MINI_H = 120;

export function Canvas({ state, actions }: Props) {
  const { dispatch } = actions;
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ tx: 40, ty: 40, k: 1 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [k, setK] = useState<number | ''>('');
  const drag = useRef<
    | { kind: 'pan'; x: number; y: number; view: View }
    | { kind: 'move'; x: number; y: number; ids: string[]; moved: boolean; id: string; additive: boolean }
    | null
  >(null);

  const images = visibleImages(state);
  const pos = (id: string) => {
    const p = state.imageLayout[id] ?? { x: 0, y: 0 };
    return { x: p.x * state.scale, y: p.y * state.scale }; // image_layout × scale (process 12)
  };
  const color = (id: string) =>
    state.clusterMemberships?.[id] !== undefined ? CLUSTER_COLORS[state.clusterMemberships[id] % CLUSTER_COLORS.length] : undefined;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setView((v) => {
        const k2 = Math.min(4, Math.max(0.1, v.k * Math.exp(-e.deltaY * 0.0015)));
        return { k: k2, tx: mx - ((mx - v.tx) * k2) / v.k, ty: my - ((my - v.ty) * k2) / v.k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, []);

  const bounds = useMemo(() => {
    if (!images.length) return { x0: 0, y0: 0, x1: 1, y1: 1 };
    const ps = images.map((i) => pos(i.id));
    return {
      x0: Math.min(...ps.map((p) => p.x)),
      y0: Math.min(...ps.map((p) => p.y)),
      x1: Math.max(...ps.map((p) => p.x)) + THUMB,
      y1: Math.max(...ps.map((p) => p.y)) + THUMB,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, state.imageLayout, state.scale]);

  const fit = () => {
    const pad = 40;
    const bw = bounds.x1 - bounds.x0;
    const bh = bounds.y1 - bounds.y0;
    const kk = Math.min(2, Math.max(0.1, Math.min((size.w - 2 * pad) / bw, (size.h - 2 * pad) / bh)));
    setView({ k: kk, tx: pad - bounds.x0 * kk + (size.w - 2 * pad - bw * kk) / 2, ty: pad - bounds.y0 * kk + (size.h - 2 * pad - bh * kk) / 2 });
  };

  // Re-fit after a similarity layout
  const layoutMode = state.layoutMode;
  const prevMode = useRef(layoutMode);
  useEffect(() => {
    if (prevMode.current !== layoutMode || state.busy.layout === false) fit();
    prevMode.current = layoutMode;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutMode, state.busy.layout]);

  const onPointerDownBg = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('world')) return;
    drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, view };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerDownImg = (e: React.PointerEvent, id: string) => {
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const ids = state.unwantedImages.includes(id) ? state.unwantedImages : [id];
    drag.current = { kind: 'move', x: e.clientX, y: e.clientY, ids, moved: false, id, additive };
    ref.current?.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      setView({ ...d.view, tx: d.view.tx + e.clientX - d.x, ty: d.view.ty + e.clientY - d.y });
    } else {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      // Process 11 — human modify image_layout (single image or selected group)
      dispatch({ type: 'moveImages', ids: d.ids, dx: dx / view.k, dy: dy / view.k });
      d.x = e.clientX;
      d.y = e.clientY;
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'move' && !d.moved) {
      if (d.additive) dispatch({ type: 'toggleUnwanted', id: d.id }); // process 17 selection
      else actions.inspect(d.id); // process 8 / 14 human select
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if ((e.key === 'Delete' || e.key === 'Backspace') && tag !== 'INPUT' && tag !== 'TEXTAREA') actions.removeUnwanted();
      if (e.key === 'Escape') dispatch({ type: 'set', patch: { unwantedImages: [] } });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, dispatch]);

  // Minimap transform
  const bw = Math.max(1, bounds.x1 - bounds.x0);
  const bh = Math.max(1, bounds.y1 - bounds.y0);
  const mk = Math.min(MINI_W / bw, MINI_H / bh) * 0.9;
  const mx = (x: number) => (x - bounds.x0) * mk + (MINI_W - bw * mk) / 2;
  const my = (y: number) => (y - bounds.y0) * mk + (MINI_H - bh * mk) / 2;
  const onMinimap = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const wx = (e.clientX - r.left - (MINI_W - bw * mk) / 2) / mk + bounds.x0;
    const wy = (e.clientY - r.top - (MINI_H - bh * mk) / 2) / mk + bounds.y0;
    setView((v) => ({ ...v, tx: size.w / 2 - wx * v.k, ty: size.h / 2 - wy * v.k }));
  };

  return (
    <section className="center">
      <div className="toolbar">
        <button onClick={actions.positionBySimilarity} disabled={!state.images.length || state.busy.layout}>
          {state.busy.layout ? 'Positioning…' : 'Position by similarity'}
        </button>
        <button
          onClick={() => actions.cluster(k === '' ? undefined : k)}
          disabled={state.layoutMode !== 'similarity' || images.length < 3 || state.busy.cluster}
          title={state.layoutMode !== 'similarity' ? 'Position images by similarity first' : 'Group images by canvas position'}
        >
          Cluster
        </button>
        <select value={k} onChange={(e) => setK(e.target.value === '' ? '' : Number(e.target.value))} title="Number of clusters">
          <option value="">k: auto</option>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              k = {n}
            </option>
          ))}
        </select>
        <button
          onClick={actions.extractClusterModifiers}
          disabled={!state.clusterMemberships || state.busy.clusterMods}
          title="Caption every clustered image and derive modifiers per cluster"
        >
          {state.busy.clusterMods ? 'Extracting…' : 'Extract cluster modifiers'}
        </button>
        <label className="slider" title="Spread images apart or bring them closer">
          spacing
          <input
            type="range"
            min={0.3}
            max={3}
            step={0.05}
            value={state.scale}
            disabled={state.layoutMode !== 'similarity'}
            onChange={(e) => dispatch({ type: 'set', patch: { scale: Number(e.target.value) } })}
          />
          {state.scale.toFixed(2)}×
        </label>
        <button onClick={fit} disabled={!images.length}>
          Fit
        </button>
        <span className="spacer" />
        <button className="danger" onClick={actions.removeUnwanted} disabled={!state.unwantedImages.length}>
          Remove selected ({state.unwantedImages.length})
        </button>
      </div>
      <div
        className="canvas"
        ref={ref}
        onPointerDown={onPointerDownBg}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {!state.images.length && (
          <div className="empty muted">
            {state.busy.generate ? 'Generating images…' : 'Generated images appear here. Build a prompt on the left and press “Generate images”.'}
          </div>
        )}
        <div className="world" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.k})` }}>
          {images.map((img) => {
            const p = pos(img.id);
            const c = color(img.id);
            const cls = [
              'thumb',
              img.id === state.inspectedImage ? 'inspected' : '',
              state.unwantedImages.includes(img.id) ? 'selected' : '',
            ].join(' ');
            return (
              <div
                key={img.id}
                className={cls}
                style={{ left: p.x, top: p.y, width: THUMB, height: THUMB, borderColor: c ?? undefined, borderWidth: c ? 5 : undefined }}
                onPointerDown={(e) => onPointerDownImg(e, img.id)}
                title={img.prompt}
              >
                <img src={img.url} alt={img.prompt} draggable={false} />
              </div>
            );
          })}
        </div>
        {state.busy.generate && state.images.length > 0 && <div className="badge">Generating…</div>}
        {images.length > 0 && (
          <svg className="minimap" width={MINI_W} height={MINI_H} onClick={onMinimap}>
            {images.map((img) => {
              const p = pos(img.id);
              return (
                <rect
                  key={img.id}
                  x={mx(p.x)}
                  y={my(p.y)}
                  width={Math.max(3, THUMB * mk)}
                  height={Math.max(3, THUMB * mk)}
                  fill={color(img.id) ?? '#888'}
                />
              );
            })}
            <rect
              className="viewport"
              x={mx(-view.tx / view.k)}
              y={my(-view.ty / view.k)}
              width={(size.w / view.k) * mk}
              height={(size.h / view.k) * mk}
            />
          </svg>
        )}
        <div className="hint small muted">
          click: inspect · shift/⌘-click: select · drag: move (selected move together) · wheel: zoom · drag background: pan · Delete: remove selected
        </div>
      </div>
    </section>
  );
}
