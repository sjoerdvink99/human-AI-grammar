// image_canvas: P9 compose, P10 compose (cluster regions + minimap), P11 human modify (drag),
// P12 human specify scale, P16 visible_images filter, P17 mark + remove unwanted images,
// P8/P14 human select (click to inspect).
import { useEffect, useMemo, useRef, useState } from 'react';
import { svgUrl } from '../api';
import { useAnalysisStatus, useCanvasModel, THUMB } from '../analysis';
import { useStore } from '../store';
import { convexHull } from '../../shared/geometry';
import type { Point } from '../../shared/types';
import { Minimap } from './Minimap';
import { Spinner } from './Spinner';
import { clusterColor } from '../colors';


export function ImageCanvas() {
  const { images, scale, selectedImageId, unwantedImages, hiddenPrompts, set, removeUnwanted } = useStore();
  const { layout, clusters, toBase } = useCanvasModel();
  const status = useAnalysisStatus();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const size = useStore((s) => s.canvasSize);
  const drag = useRef<{ kind: 'pan' | 'image'; id?: string; start: Point; origin: Point; moved: boolean } | null>(null);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) set({ canvasSize: { w: el.clientWidth, h: el.clientHeight } });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);


  // P16: visible_images = images whose prompt is visible
  const hidden = useMemo(() => new Set(hiddenPrompts), [hiddenPrompts]);
  const visibleImages = images.filter((im) => !hidden.has(im.prompt));
  const placed = visibleImages.filter((im) => layout[im.id]);
  const pending = visibleImages.filter((im) => !layout[im.id]);
  const unwanted = new Set(unwantedImages);
  const half = THUMB / 2;

  const hulls = useMemo(() => {
    const byCluster = new Map<number, Point[]>();
    for (const im of placed) {
      const c = clusters[im.id];
      const p = layout[im.id];
      const pad = half + 10;
      const pts = byCluster.get(c) ?? [];
      pts.push({ x: p.x - pad, y: p.y - pad }, { x: p.x + pad, y: p.y - pad }, { x: p.x - pad, y: p.y + pad }, { x: p.x + pad, y: p.y + pad });
      byCluster.set(c, pts);
    }
    return [...byCluster.entries()].map(([c, pts]) => ({ c, hull: convexHull(pts) }));
  }, [placed, clusters, layout, half]);
  const clusterCount = new Set(Object.values(clusters)).size;

  const onPointerDown = (e: React.PointerEvent, id?: string) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = id
      ? { kind: 'image', id, start: { x: e.clientX, y: e.clientY }, origin: layout[id], moved: false }
      : { kind: 'pan', start: { x: e.clientX, y: e.clientY }, origin: pan, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (d.kind === 'pan') setPan({ x: d.origin.x + dx, y: d.origin.y + dy });
    else if (d.id) {
      // P11 human modify: image_layout_1 → image_layout_2
      const base = toBase({ x: d.origin.x + dx, y: d.origin.y + dy });
      set({ layoutOverrides: { ...useStore.getState().layoutOverrides, [d.id]: base } });
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || d.kind !== 'image' || !d.id) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      // P17 human select: unwanted_images_1*
      const s = new Set(unwantedImages);
      if (s.has(d.id)) s.delete(d.id); else s.add(d.id);
      set({ unwantedImages: [...s] });
    } else {
      set({ selectedImageId: d.id === selectedImageId ? null : d.id }); // P8 selected_image / P14 inspected_image
    }
  };

  return (
    <div className="canvas-wrap">
      <div className="toolbar">
        <label className="scale">
          Spread
          <input type="range" min={0.4} max={2.5} step={0.05} value={scale} onChange={(e) => set({ scale: Number(e.target.value) })} aria-label="Layout scale" />
          <span>{scale.toFixed(2)}×</span>
        </label>
        <button className="ghost" onClick={() => { set({ layoutOverrides: {}, scale: 1 }); setPan({ x: 0, y: 0 }); }} title="Discard manual positions, spread and panning">Reset layout</button>
        <span className="sep" />
        {unwantedImages.length > 0 ? (
          <>
            <button className="danger" onClick={removeUnwanted}>Remove {unwantedImages.length} marked</button>
            <button className="ghost" onClick={() => set({ unwantedImages: [] })}>Clear marks</button>
          </>
        ) : (
          <span className="hint">Click an image to inspect · Shift-click to mark for removal · Drag to move</span>
        )}
        <span className="grow" />
        {(status.embedding > 0 || status.captioning > 0) && (
          <Spinner label={`${status.embedding ? `placing ${status.embedding}` : ''}${status.embedding && status.captioning ? ' · ' : ''}${status.captioning ? `describing ${status.captioning}` : ''}`} />
        )}
        {placed.length > 0 && <span className="hint">{placed.length} shown · {clusterCount} cluster{clusterCount === 1 ? '' : 's'}</span>}
      </div>
      {status.errors.length > 0 && <p className="error inline">{status.errors.join(' · ')}</p>}

      <div
        className="viewport"
        ref={viewportRef}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {images.length === 0 && <div className="empty">Generated images appear here, arranged by visual similarity.</div>}
        <div className="world" style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}>
          <svg className="hulls" width={1} height={1} style={{ overflow: 'visible' }}>
            {clusterCount > 1 && hulls.map(({ c, hull }) => (
              <g key={c}>
                <polygon points={hull.map((p) => `${p.x},${p.y}`).join(' ')} fill={clusterColor(c)} fillOpacity={0.1} stroke={clusterColor(c)} strokeOpacity={0.5} strokeWidth={2} strokeLinejoin="round" />
                {hull[0] && <text x={Math.min(...hull.map((p) => p.x)) + 6} y={Math.min(...hull.map((p) => p.y)) - 6} fill={clusterColor(c)} fontSize={13} fontWeight={600}>Cluster {c + 1}</text>}
              </g>
            ))}
          </svg>
          {placed.map((im) => {
            const p = layout[im.id];
            const c = clusters[im.id];
            return (
              <div
                key={im.id}
                className={`thumb ${im.id === selectedImageId ? 'selected' : ''} ${unwanted.has(im.id) ? 'unwanted' : ''}`}
                style={{ left: p.x - half, top: p.y - half, width: THUMB, height: THUMB, borderColor: clusterCount > 1 ? clusterColor(c) : undefined }}
                onPointerDown={(e) => onPointerDown(e, im.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                title={im.prompt}
              >
                <img src={svgUrl(im.svg)} alt={useStore.getState().imageCaptions[im.id] ?? im.prompt} draggable={false} />
                {unwanted.has(im.id) && <span className="x">✕</span>}
              </div>
            );
          })}
        </div>
        {pending.length > 0 && (
          <div className="tray" onPointerDown={(e) => e.stopPropagation()}>
            <Spinner label={`Placing ${pending.length} new image${pending.length > 1 ? 's' : ''}…`} />
            {pending.map((im) => <img key={im.id} src={svgUrl(im.svg)} alt="" />)}
          </div>
        )}
        {placed.length > 0 && (
          <Minimap world={size} layout={layout} clusters={clusters} ids={placed.map((im) => im.id)} pan={pan} viewport={size} showClusters={clusterCount > 1}
            onNavigate={(p) => setPan({ x: size.w / 2 - p.x, y: size.h / 2 - p.y })} />
        )}
      </div>
    </div>
  );
}
