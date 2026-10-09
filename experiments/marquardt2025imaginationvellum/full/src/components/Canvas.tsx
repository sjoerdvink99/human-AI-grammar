import { useEffect, useMemo, useRef, useState } from 'react';
import { usePage, useStore, uid } from '../store.ts';
import type { CanvasItem, ImageItem, Point, Rect, StrokeItem } from '../types.ts';
import { mapFidelity, mapVariation, normalizedDistance, bbox, samplePath, center, DIVERGENCE_DISTANCE } from '../pipeline.ts';
import { strokePath } from '../raster.ts';
import { extractProvenance, RELATION_COLORS } from '../provenance.ts';
import {
  cropRegion,
  previewSemanticPath,
  runLens,
  runSemanticPath,
  runStamp,
  runStylePath,
  runTransformPath,
  runVariationPath,
} from '../processes.ts';
import { notify } from '../notify.ts';
import { importImageFiles } from '../importer.ts';

type Drag =
  | { mode: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { mode: 'move'; start: Point; orig: Map<string, Point>; moved: boolean }
  | { mode: 'resize'; id: string; start: Point; orig: CanvasItem }
  | { mode: 'marquee'; start: Point; cur: Point; additive: boolean }
  | { mode: 'stroke'; points: Point[] }
  | { mode: 'overlay'; id: string; points: Point[] }
  | { mode: 'path'; points: Point[] }
  | { mode: 'rect'; start: Point; square: boolean };

const PATH_TOOLS = new Set(['semantic', 'transform', 'variation', 'style']);

export function Canvas() {
  const page = usePage();
  const s = useStore();
  const { view, tool, selection, refineItemId } = s;
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [liveStroke, setLiveStroke] = useState<Point[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [space, setSpace] = useState(false);
  const [provId, setProvId] = useState<string | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>();

  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const r = ref.current!.getBoundingClientRect();
    return { x: view.x + (e.clientX - r.left) / view.zoom, y: view.y + (e.clientY - r.top) / view.zoom };
  };

  // keyboard: delete, escape, space-to-pan
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable=true]');
      if (typing) return;
      if (e.code === 'Space') {
        setSpace(true);
        e.preventDefault();
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && useStore.getState().selection.length) {
        useStore.getState().removeItems(useStore.getState().selection);
        useStore.getState().commit('delete');
      }
      if (e.key === 'Escape') {
        useStore.setState({ selection: [], draft: null, refineItemId: null });
      }
    };
    const up = (e: KeyboardEvent) => e.code === 'Space' && setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // wheel zoom around the cursor (non-passive listener)
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = useStore.getState().view;
      const r = el.getBoundingClientRect();
      if (!(e.ctrlKey || e.metaKey)) {
        // two-finger scroll / wheel pans; ctrl/cmd (or pinch) zooms
        useStore.getState().setView({ ...v, x: v.x + e.deltaX / v.zoom, y: v.y + e.deltaY / v.zoom });
        return;
      }
      {
        const factor = Math.exp(-e.deltaY * 0.01);
        const zoom = Math.max(0.15, Math.min(4, v.zoom * factor));
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        const wx = v.x + mx / v.zoom;
        const wy = v.y + my / v.zoom;
        useStore.getState().setView({ zoom, x: wx - mx / zoom, y: wy - my / zoom });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const itemAt = (p: Point): CanvasItem | undefined => {
    for (let k = page.items.length - 1; k >= 0; k--) {
      const it = page.items[k];
      if (p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it;
    }
  };

  const run = (fn: () => Promise<unknown>) => {
    fn().catch((e) => notify((e as Error).message));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.item-ui, textarea')) return;
    ref.current!.setPointerCapture(e.pointerId);
    const p = toWorld(e);
    if (e.button === 1 || space) {
      drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      return;
    }
    setEditingId(null);
    // process 10: human modify — draw over the generated sketch being refined
    if (refineItemId) {
      const it = page.items.find((i) => i.id === refineItemId);
      if (it && p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) {
        drag.current = { mode: 'overlay', id: it.id, points: [p] };
        setLiveStroke([p]);
        return;
      }
    }
    const handle = (e.target as HTMLElement).dataset.handle;
    if (handle) {
      const it = page.items.find((i) => i.id === handle)!;
      drag.current = { mode: 'resize', id: handle, start: p, orig: it };
      return;
    }
    switch (tool) {
      case 'select': {
        const it = itemAt(p);
        if (it) {
          let sel = selection;
          if (e.shiftKey) sel = sel.includes(it.id) ? sel.filter((x) => x !== it.id) : [...sel, it.id];
          else if (!sel.includes(it.id)) sel = [it.id];
          s.setSelection(sel);
          const orig = new Map(page.items.filter((i) => sel.includes(i.id)).map((i) => [i.id, { x: i.x, y: i.y }]));
          drag.current = { mode: 'move', start: p, orig, moved: false };
        } else {
          drag.current = { mode: 'marquee', start: p, cur: p, additive: e.shiftKey };
          if (!e.shiftKey) s.setSelection([]);
        }
        break;
      }
      case 'draw':
        drag.current = { mode: 'stroke', points: [p] };
        setLiveStroke([p]);
        break;
      case 'text': {
        const id = uid('txt');
        s.addItems([{ id, kind: 'text', x: p.x, y: p.y - 12, w: 200, h: 34, text: '', fontSize: 20, createdAt: Date.now() }]);
        setEditingId(id);
        s.setSelection([id]);
        break;
      }
      case 'tag': {
        const id = uid('tag');
        s.addItems([{ id, kind: 'tag', x: p.x - 60, y: p.y - 16, w: 120, h: 32, text: '', createdAt: Date.now() }]);
        setEditingId(id);
        s.setSelection([id]);
        break;
      }
      case 'stamp':
        run(() => runStamp(p));
        break;
      case 'lens':
      case 'crop':
        drag.current = { mode: 'rect', start: p, square: tool === 'lens' };
        s.setDraft({ kind: 'rect', points: [], rect: { x: p.x, y: p.y, w: 0, h: 0 } });
        break;
      default:
        if (PATH_TOOLS.has(tool)) {
          if (tool !== 'semantic' && !selection.length) {
            notify('Select the source item first (Select tool), then draw the path.');
            return;
          }
          drag.current = { mode: 'path', points: [p] };
          s.setDraft({ kind: 'path', points: [p] });
        }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toWorld(e);
    switch (d.mode) {
      case 'pan':
        s.setView({ ...view, x: d.vx - (e.clientX - d.sx) / view.zoom, y: d.vy - (e.clientY - d.sy) / view.zoom });
        break;
      case 'move': {
        const dx = p.x - d.start.x;
        const dy = p.y - d.start.y;
        d.moved = true;
        s.updateItems((it) => {
          const o = d.orig.get(it.id);
          return o ? { ...it, x: o.x + dx, y: o.y + dy } : it;
        });
        break;
      }
      case 'resize': {
        const o = d.orig;
        let w = Math.max(20, o.w + (p.x - d.start.x));
        let h = Math.max(20, o.h + (p.y - d.start.y));
        if (o.kind === 'image' || o.kind === 'stroke') {
          const k = Math.max(w / o.w, h / o.h);
          w = o.w * k;
          h = o.h * k;
        }
        const patch: Partial<CanvasItem> = { w, h };
        if (o.kind === 'stroke') (patch as Partial<StrokeItem>).points = o.points.map((q) => ({ x: (q.x * w) / o.w, y: (q.y * h) / o.h }));
        s.updateItem(o.id, patch);
        break;
      }
      case 'marquee':
        d.cur = p;
        setMarquee(rectFrom(d.start, p));
        break;
      case 'stroke':
      case 'overlay':
        d.points.push(p);
        setLiveStroke([...d.points]);
        break;
      case 'path':
        d.points.push(p);
        s.setDraft({ kind: 'path', points: [...d.points] });
        break;
      case 'rect': {
        let r = rectFrom(d.start, p);
        if (d.square) {
          const size = Math.max(r.w, r.h);
          r = { x: p.x < d.start.x ? d.start.x - size : d.start.x, y: p.y < d.start.y ? d.start.y - size : d.start.y, w: size, h: size };
        }
        s.setDraft({ kind: 'rect', points: [], rect: r });
        break;
      }
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const st = useStore.getState();
    switch (d.mode) {
      case 'move':
        if (d.moved) st.commit('move');
        break;
      case 'resize':
        st.commit('resize');
        break;
      case 'marquee': {
        const r = rectFrom(d.start, d.cur);
        const hit = page.items.filter((i) => i.x >= r.x && i.y >= r.y && i.x + i.w <= r.x + r.w && i.y + i.h <= r.y + r.h).map((i) => i.id);
        st.setSelection(d.additive ? [...new Set([...st.selection, ...hit])] : hit);
        setMarquee(null);
        break;
      }
      case 'stroke': {
        setLiveStroke(null);
        if (d.points.length < 2) break;
        const b = bbox(d.points.map((q) => ({ ...q, w: 0, h: 0 })));
        const pad = st.drawWidth;
        const x = b.x - pad;
        const y = b.y - pad;
        st.addItems([
          {
            id: uid('stroke'),
            kind: 'stroke',
            x,
            y,
            w: b.w + 2 * pad,
            h: b.h + 2 * pad,
            points: d.points.map((q) => ({ x: q.x - x, y: q.y - y })),
            color: st.drawColor,
            width: st.drawWidth,
            createdAt: Date.now(),
          },
        ]);
        st.commit('draw');
        break;
      }
      case 'overlay': {
        setLiveStroke(null);
        const it = st.page().items.find((i) => i.id === d.id) as ImageItem;
        if (!it || d.points.length < 2) break;
        const rel = d.points.map((q) => ({ x: (q.x - it.x) / it.w, y: (q.y - it.y) / it.h }));
        const versions = [...(it.versions ?? [{ svg: it.svg ?? '', overlay: [] }])];
        const vi = it.versionIndex ?? versions.length - 1;
        versions[vi] = { ...versions[vi], overlay: [...versions[vi].overlay, rel] };
        st.updateItem(it.id, { versions, versionIndex: vi } as Partial<ImageItem>);
        break;
      }
      case 'path': {
        const path = d.points;
        st.setDraft(null);
        if (path.length < 3) break;
        const oid = uid('ov');
        st.addOverlay(oid, { kind: 'path', points: path });
        const fn = { semantic: runSemanticPath, transform: runTransformPath, variation: runVariationPath, style: runStylePath }[
          tool as 'semantic'
        ];
        fn(path)
          .catch((e) => notify((e as Error).message))
          .finally(() => useStore.getState().removeOverlay(oid));
        break;
      }
      case 'rect': {
        const r = st.draft?.rect;
        st.setDraft(null);
        if (!r || r.w < 16 || r.h < 16) break;
        if (tool === 'lens') {
          const oid = uid('ov');
          st.addOverlay(oid, { kind: 'rect', points: [], rect: r });
          runLens(r)
            .catch((e) => notify((e as Error).message))
            .finally(() => useStore.getState().removeOverlay(oid));
        } else {
          cropRegion(r)
            .then(() => notify('Part added to the recompose tray.', 'info'))
            .catch((e) => notify((e as Error).message));
        }
        break;
      }
    }
  };

  // process 12: hover → provenance (after a short dwell)
  const onItemEnter = (id: string) => {
    if (!s.provenanceOn || tool !== 'select' || drag.current) return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setProvId(id), 300);
  };
  const onItemLeave = () => {
    clearTimeout(hoverTimer.current);
    setProvId(null);
  };
  const prov = useMemo(() => {
    if (!provId) return null;
    const g = extractProvenance(provId, page.items);
    return g.links.length || g.looseTags.length ? g : null;
  }, [provId, page.items]);
  const provNodes = useMemo(() => new Set(prov?.nodes.map((n) => n.itemId)), [prov]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) importImageFiles(files, toWorld(e)).catch((err) => notify(err.message));
  };

  const cursor = space ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
  const selected = new Set(selection);
  const selRect = selection.length ? bbox(page.items.filter((i) => selected.has(i.id))) : null;

  return (
    <div
      ref={ref}
      className="canvas"
      style={{ cursor, backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`, backgroundPosition: `${-view.x * view.zoom}px ${-view.y * view.zoom}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <div className="world" style={{ transform: `scale(${view.zoom}) translate(${-view.x}px, ${-view.y}px)` }}>
        {page.items.map((it) => (
          <ItemView
            key={it.id}
            item={it}
            selected={selected.has(it.id)}
            faded={!!prov && !provNodes.has(it.id)}
            editing={editingId === it.id}
            refining={refineItemId === it.id}
            onEnter={() => onItemEnter(it.id)}
            onLeave={onItemLeave}
            onDoubleClick={() => (it.kind === 'text' || it.kind === 'tag') && setEditingId(it.id)}
            onEditDone={(text) => {
              setEditingId(null);
              if (!text.trim()) useStore.getState().removeItems([it.id]);
              else {
                const w = it.kind === 'tag' ? Math.max(80, text.length * 8.5 + 24) : it.w;
                const h = it.kind === 'text' ? Math.max(34, text.split('\n').length * (it as { fontSize: number }).fontSize * 1.3 + 8) : it.h;
                useStore.getState().updateItem(it.id, { text, w, h } as Partial<CanvasItem>);
              }
              useStore.getState().commit(it.kind === 'tag' ? 'local tag' : 'text');
            }}
          />
        ))}
        {selection.length === 1 && tool === 'select' && selRect && (
          <div className="handle" data-handle={selection[0]} style={{ left: selRect.x + selRect.w - 6, top: selRect.y + selRect.h - 6 }} />
        )}
        <svg className="overlay" width="1" height="1">
          {liveStroke && (
            <path d={strokePath(liveStroke)} fill="none" stroke={refineItemId ? '#d6336c' : s.drawColor} strokeWidth={refineItemId ? 3 : s.drawWidth} strokeLinecap="round" />
          )}
          {marquee && <rect {...rectAttrs(marquee)} className="marquee" />}
          {s.draft && <DraftView draft={s.draft} live />}
          {s.pendingOverlays.map((o) => (
            <DraftView key={o.id} draft={o.draft} />
          ))}
          {prov && <ProvenanceOverlay graph={prov} items={page.items} />}
        </svg>
        {prov && prov.looseTags.length > 0 && (
          <LooseTags graph={prov} items={page.items} />
        )}
      </div>
    </div>
  );
}

function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
const rectAttrs = (r: Rect) => ({ x: r.x, y: r.y, width: r.w, height: r.h });

// ------------------------------------------------------------------ item rendering

function ItemView(props: {
  item: CanvasItem;
  selected: boolean;
  faded: boolean;
  editing: boolean;
  refining: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onDoubleClick: () => void;
  onEditDone: (text: string) => void;
}) {
  const { item: it } = props;
  const cls = ['item', `item-${it.kind}`, props.selected && 'selected', props.faded && 'faded', props.refining && 'refining']
    .filter(Boolean)
    .join(' ');
  const style = { left: it.x, top: it.y, width: it.w, height: it.h };
  const common = { className: cls, style, onPointerEnter: props.onEnter, onPointerLeave: props.onLeave, onDoubleClick: props.onDoubleClick };

  if (it.kind === 'stroke')
    return (
      <div {...common}>
        <svg width={it.w} height={it.h} style={{ overflow: 'visible' }}>
          <path d={strokePath(it.points)} fill="none" stroke={it.color} strokeWidth={it.width} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );

  if (it.kind === 'image') {
    const vi = it.versionIndex ?? (it.versions ? it.versions.length - 1 : 0);
    const overlay = it.versions?.[vi]?.overlay ?? [];
    const src = it.versions?.length ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(it.versions[vi].svg)}` : it.src;
    return (
      <div {...common}>
        {it.status === 'ready' && <img src={src} draggable={false} alt="" />}
        {it.status === 'pending' && (
          <div className="pending">
            <div className="spinner" />
            <span>{it.provenance?.op ?? 'generating'}…</span>
          </div>
        )}
        {it.status === 'error' && <div className="error-box">⚠ {it.error}</div>}
        {overlay.length > 0 && (
          <svg className="drawover" viewBox="0 0 1 1" preserveAspectRatio="none">
            {overlay.map((pts, k) => (
              <path key={k} d={strokePath(pts)} fill="none" stroke="#d6336c" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
            ))}
          </svg>
        )}
        {it.busy && (
          <div className="busy">
            <div className="spinner" /> {it.busy}
          </div>
        )}
        {it.versions && it.versions.length > 1 && <div className="badge">v{vi + 1}/{it.versions.length}</div>}
        {it.label && <div className="item-label" title={it.label}>{it.label}</div>}
        {it.analysis && <div className="analysis">{it.analysis}</div>}
      </div>
    );
  }

  if (props.editing && (it.kind === 'text' || it.kind === 'tag'))
    return (
      <div {...common}>
        <EditBox
          initial={it.text}
          placeholder={it.kind === 'tag' ? 'local tag…' : 'text…'}
          fontSize={it.kind === 'text' ? it.fontSize : 14}
          multiline={it.kind === 'text'}
          onDone={props.onEditDone}
        />
      </div>
    );

  if (it.kind === 'text')
    return (
      <div {...common} style={{ ...style, fontSize: it.fontSize }}>
        {it.text}
      </div>
    );
  return (
    <div {...common} title="local tag — influences nearby generations (double-click to edit)">
      <span className="tag-dot">#</span>
      {it.text}
    </div>
  );
}

/** Inline editor for text items and local tags. Commits exactly once: on Enter/blur or when unmounted. */
function EditBox(props: { initial: string; placeholder: string; fontSize: number; multiline: boolean; onDone: (text: string) => void }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const value = useRef(props.initial);
  const done = useRef(false);
  const onDone = useRef(props.onDone);
  onDone.current = props.onDone;
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone.current(value.current);
  };
  useEffect(() => {
    // focus after the creating pointer event has finished (its mousedown would blur us otherwise)
    const t = setTimeout(() => ta.current?.focus(), 30);
    return () => {
      clearTimeout(t);
      finish();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <textarea
      ref={ta}
      className="item-ui"
      defaultValue={props.initial}
      placeholder={props.placeholder}
      style={{ fontSize: props.fontSize }}
      onChange={(e) => (value.current = e.target.value)}
      onBlur={() => document.activeElement !== ta.current && finish()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (!props.multiline || !e.shiftKey)) {
          e.preventDefault();
          finish();
        }
        if (e.key === 'Escape') finish();
      }}
    />
  );
}

// ------------------------------------------------------------------ path / lens preview

function DraftView({ draft, live }: { draft: NonNullable<ReturnType<typeof useStore.getState>['draft']>; live?: boolean }) {
  const tool = useStore((s) => s.tool);
  const page = usePage();
  const selection = useStore((s) => s.selection);
  if (draft.kind === 'rect' && draft.rect)
    return <rect {...rectAttrs(draft.rect)} className={live ? 'lens-draft' : 'lens-pending'} />;
  if (draft.points.length < 2) return null;
  const d = strokePath(draft.points);
  let markers: JSX.Element[] = [];
  if (live && draft.points.length > 2) {
    if (tool === 'semantic' || tool === 'transform') {
      // tag_weights preview at each sample position
      const prev = previewSemanticPath(draft.points);
      markers = prev.samples.map((pt, i) => (
        <g key={i} transform={`translate(${pt.x},${pt.y})`}>
          <circle r={7} className="sample" />
          {prev.weights[i]
            .filter((w) => !w.global)
            .slice(0, 4)
            .map((w, k) => (
              <g key={k} transform={`translate(12, ${-20 + k * 14})`}>
                <rect width={60 * w.weight} height={9} fill="#f08c00" opacity={0.8} />
                <text x={64} y={8} className="weight-label">
                  {w.text} {w.weight.toFixed(2)}
                </text>
              </g>
            ))}
        </g>
      ));
    } else if ((tool === 'variation' || tool === 'style') && selection.length) {
      const src = bbox(page.items.filter((i) => selection.includes(i.id)));
      markers = samplePath(draft.points).map((pt, i) => {
        const dn = normalizedDistance(pt, src);
        const label = tool === 'variation' ? `${mapVariation(dn).control.type} · g${mapVariation(dn).guidanceScale}` : `${mapFidelity(dn)} fidelity`;
        return (
          <g key={i} transform={`translate(${pt.x},${pt.y})`}>
            <circle r={7} className="sample" style={{ fill: `hsl(${210 - dn * 200}, 70%, 55%)` }} />
            <text x={12} y={4} className="weight-label">
              {label}
            </text>
          </g>
        );
      });
      // distance bands around the source (near / mid / far)
      [3, 2, 1].forEach((k) => {
        const pad = (DIVERGENCE_DISTANCE * k) / 3;
        markers.unshift(
          <rect key={`band${k}`} x={src.x - pad} y={src.y - pad} width={src.w + 2 * pad} height={src.h + 2 * pad} rx={pad} className="div-band" />,
        );
      });
    }
  }
  return (
    <g>
      <path d={d} className={`path-draft path-${tool}`} />
      {markers}
    </g>
  );
}

// ------------------------------------------------------------------ provenance view (process 12 tool translate)

function ProvenanceOverlay({ graph, items }: { graph: ReturnType<typeof extractProvenance>; items: CanvasItem[] }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <g className="prov">
      {graph.links.map((l, k) => {
        const a = byId.get(l.from);
        const b = byId.get(l.to);
        if (!a || !b) return null;
        const p = center(a);
        const q = center(b);
        const mx = (p.x + q.x) / 2;
        const my = (p.y + q.y) / 2 - Math.abs(p.x - q.x) * 0.15;
        return (
          <g key={k}>
            <path
              d={`M${p.x} ${p.y} Q${mx} ${my} ${q.x} ${q.y}`}
              stroke={RELATION_COLORS[l.relation]}
              strokeWidth={Math.max(1.5, 4 - l.depth + (l.weight ?? 0) * 2)}
              fill="none"
              markerEnd=""
              strokeDasharray={l.relation === 'tag' ? '6 4' : undefined}
            />
            <circle cx={q.x} cy={q.y} r={4} fill={RELATION_COLORS[l.relation]} />
          </g>
        );
      })}
      {graph.nodes.map((n) => {
        const it = byId.get(n.itemId);
        if (!it) return null;
        return <rect key={n.itemId} {...rectAttrs(it)} fill="none" stroke={n.depth === 0 ? '#212529' : '#868e96'} strokeWidth={n.depth === 0 ? 3 : 1.5} rx={4} />;
      })}
    </g>
  );
}

function LooseTags({ graph, items }: { graph: ReturnType<typeof extractProvenance>; items: CanvasItem[] }) {
  const root = items.find((i) => i.id === graph.root);
  if (!root) return null;
  const tags = [...new Map(graph.looseTags.map((t) => [t.text + t.global, t])).values()];
  return (
    <div className="loose-tags" style={{ left: root.x, top: root.y + root.h + 8 }}>
      {tags.map((t, k) => (
        <span key={k} className={t.global ? 'chip global' : 'chip'}>
          {t.global ? '🌐 ' : '#'}
          {t.text}
          {!t.global && ` ${t.weight.toFixed(2)}`}
        </span>
      ))}
    </div>
  );
}
