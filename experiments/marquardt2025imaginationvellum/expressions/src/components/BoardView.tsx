import { useEffect, useMemo, useRef, useState } from 'react';
import { commit, getState, setState, toast, uid, updateBoard, useStore, type Tool } from '../store.ts';
import { bbox, dist, inRect, intersects, pathLength, pointsToPath, rectFromPoints } from '../geometry.ts';
import { svgDataUri } from '../svgutil.ts';
import {
  addPart, runLens, runRegionGenerate, runSemanticPath, runStamp, runStyle, runTransform, runVariation,
} from '../actions.ts';
import { STYLES, type Point, type Rect } from '../types.ts';

type Drag =
  | { mode: 'stroke' | 'path'; points: Point[]; targetId?: string; shift: boolean }
  | { mode: 'rect'; start: Point; cur: Point }
  | { mode: 'marquee'; start: Point; cur: Point }
  | { mode: 'move'; start: Point; moved: boolean }
  | { mode: 'tagclick'; at: Point; tagId?: string }
  | { mode: 'resize'; id: string; start: Point; orig: Rect }
  | { mode: 'pan'; startScreen: Point; origView: View };

interface View { x: number; y: number; scale: number }

const PATH_TOOLS: Tool[] = ['semantic', 'transform', 'variation', 'style'];
const PATH_COLORS: Partial<Record<Tool, string>> = {
  semantic: '#7c3aed', transform: '#0891b2', variation: '#d97706', style: '#db2777',
};

export function BoardView() {
  const board = useStore((s) => s.board);
  const svgs = useStore((s) => s.svgs);
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => s.selection);
  const parts = useStore((s) => s.parts);
  const guide = useStore((s) => s.guide);
  const sourceSelection = useStore((s) => s.sourceSelection);
  const showStrokes = useStore((s) => s.showStrokes);
  const style = useStore((s) => s.style);

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [space, setSpace] = useState(false);
  const [tagDraft, setTagDraft] = useState<{ x: number; y: number; id?: string; text: string } | null>(null);
  // Move-drag original positions are kept in a ref to avoid re-render churn.
  const moveOrig = useRef<{ sketches: Record<string, Point>; tags: Record<string, Point>; strokes: Record<string, Point[]> }>({ sketches: {}, tags: {}, strokes: {} });

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keyboard: space = pan, Delete = remove selection, Escape = clear.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.closest?.('input, textarea');
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === 'Space') { setSpace(true); e.preventDefault(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && getState().selection.length) deleteSelection();
      if (e.key === 'Escape') setState({ selection: [], sourceSelection: null, guide: null });
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') setSpace(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: view.x + (e.clientX - r.left) / view.scale, y: view.y + (e.clientY - r.top) / view.scale };
  };
  const toScreen = (p: Point) => ({ left: (p.x - view.x) * view.scale, top: (p.y - view.y) * view.scale });

  // Non-passive wheel listener: pinch/ctrl = zoom, otherwise pan.
  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        if (e.ctrlKey || e.metaKey) {
          const r = el.getBoundingClientRect();
          const wx = v.x + (e.clientX - r.left) / v.scale, wy = v.y + (e.clientY - r.top) / v.scale;
          const scale = Math.max(0.2, Math.min(4, v.scale * Math.exp(-e.deltaY * 0.01)));
          return { scale, x: wx - (e.clientX - r.left) / scale, y: wy - (e.clientY - r.top) / scale };
        }
        return { ...v, x: v.x + e.deltaX / v.scale, y: v.y + e.deltaY / v.scale };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  function hitTarget(e: React.PointerEvent): { kind: string; id: string } | null {
    const el = (e.target as Element).closest('[data-kind]');
    return el ? { kind: el.getAttribute('data-kind')!, id: el.getAttribute('data-id')! } : null;
  }

  function onPointerDown(e: React.PointerEvent) {
    if (tagDraft) return;
    e.preventDefault(); // no text selection while drawing/dragging
    svgRef.current!.setPointerCapture(e.pointerId);
    const p = toWorld(e);
    const hit = hitTarget(e);
    if (space || e.button === 1) {
      setDrag({ mode: 'pan', startScreen: { x: e.clientX, y: e.clientY }, origView: view });
      return;
    }
    switch (tool) {
      case 'pen':
        setDrag({ mode: 'stroke', points: [p], shift: false });
        break;
      case 'tag':
        // Open the input on pointer-up so the click does not immediately blur it.
        setDrag({ mode: 'tagclick', at: p, tagId: hit?.kind === 'tag' ? hit.id : undefined });
        break;
      case 'select': {
        if (hit?.kind === 'handle') {
          const s = board.sketches.find((k) => k.id === hit.id)!;
          setDrag({ mode: 'resize', id: s.id, start: p, orig: { x: s.x, y: s.y, w: s.w, h: s.h } });
          break;
        }
        if (hit && (hit.kind === 'sketch' || hit.kind === 'tag' || hit.kind === 'stroke')) {
          let sel = selection;
          if (e.shiftKey) sel = sel.includes(hit.id) ? sel.filter((x) => x !== hit.id) : [...sel, hit.id];
          else if (!sel.includes(hit.id)) sel = [hit.id];
          setState({ selection: sel });
          moveOrig.current = {
            sketches: Object.fromEntries(board.sketches.filter((s) => sel.includes(s.id)).map((s) => [s.id, { x: s.x, y: s.y }])),
            tags: Object.fromEntries(board.localTags.filter((s) => sel.includes(s.id)).map((s) => [s.id, { x: s.x, y: s.y }])),
            strokes: Object.fromEntries(board.strokes.filter((s) => sel.includes(s.id)).map((s) => [s.id, s.points])),
          };
          setDrag({ mode: 'move', start: p, moved: false });
        } else {
          if (!e.shiftKey) setState({ selection: [] });
          setDrag({ mode: 'marquee', start: p, cur: p });
        }
        break;
      }
      case 'generate': case 'lens': case 'remix':
        setState({ sourceSelection: null });
        setDrag({ mode: 'rect', start: p, cur: p });
        break;
      case 'semantic': case 'transform': case 'variation': case 'style':
        setDrag({ mode: 'path', points: [p], targetId: hit?.kind === 'sketch' ? hit.id : undefined, shift: e.shiftKey });
        break;
      case 'stamp':
        runStamp(p);
        break;
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drag) return;
    const p = toWorld(e);
    switch (drag.mode) {
      case 'stroke': case 'path':
        if (dist(drag.points[drag.points.length - 1], p) > 1.5 / view.scale) setDrag({ ...drag, points: [...drag.points, p] });
        break;
      case 'rect': case 'marquee':
        setDrag({ ...drag, cur: p });
        break;
      case 'pan':
        setView({ ...drag.origView, x: drag.origView.x - (e.clientX - drag.startScreen.x) / view.scale, y: drag.origView.y - (e.clientY - drag.startScreen.y) / view.scale });
        break;
      case 'move': {
        const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        const o = moveOrig.current;
        updateBoard((b) => ({
          ...b,
          sketches: b.sketches.map((s) => (o.sketches[s.id] ? { ...s, x: o.sketches[s.id].x + dx, y: o.sketches[s.id].y + dy } : s)),
          localTags: b.localTags.map((t) => (o.tags[t.id] ? { ...t, x: o.tags[t.id].x + dx, y: o.tags[t.id].y + dy } : t)),
          strokes: b.strokes.map((s) => (o.strokes[s.id] ? { ...s, points: o.strokes[s.id].map((q) => ({ x: q.x + dx, y: q.y + dy })) } : s)),
        }));
        if (!drag.moved && Math.hypot(dx, dy) > 2) setDrag({ ...drag, moved: true });
        break;
      }
      case 'resize': {
        const k = Math.max(0.2, (drag.orig.w + (p.x - drag.start.x)) / drag.orig.w);
        updateBoard((b) => ({ ...b, sketches: b.sketches.map((s) => (s.id === drag.id ? { ...s, w: drag.orig.w * k, h: drag.orig.h * k } : s)) }));
        break;
      }
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    switch (d.mode) {
      case 'stroke':
        if (d.points.length > 1) {
          updateBoard((b) => ({ ...b, strokes: [...b.strokes, { id: uid(), points: d.points, color: '#334155', width: 2.5 }] }));
          commit('draw');
        }
        break;
      case 'path': {
        if (pathLength(d.points) < 10) {
          // A click: select the sketch (human select step of P4/P5/P6).
          if (d.targetId && tool !== 'semantic') {
            const sel = getState().selection;
            const multi = tool === 'transform' && d.shift;
            setState({ selection: multi ? (sel.includes(d.targetId) ? sel.filter((x) => x !== d.targetId) : [...sel, d.targetId]) : [d.targetId] });
          } else if (tool === 'semantic') toast('Drag to draw a semantic path through your tags.');
          break;
        }
        if (tool === 'semantic') runSemanticPath(d.points);
        else if (!getState().selection.some((id) => board.sketches.some((s) => s.id === id && s.svgId))) {
          toast('First click a sketch to select it, then drag a path.');
        } else if (tool === 'transform') runTransform(d.points);
        else if (tool === 'variation') runVariation(d.points);
        else if (tool === 'style') runStyle(d.points);
        break;
      }
      case 'rect': {
        const r = rectFromPoints(d.start, d.cur);
        if (r.w < 12 || r.h < 12) break;
        if (tool === 'generate') setState({ sourceSelection: r });
        else if (tool === 'lens') runLens(r);
        else if (tool === 'remix') addPart(r);
        break;
      }
      case 'marquee': {
        const r = rectFromPoints(d.start, d.cur);
        if (r.w < 4 && r.h < 4) break;
        const ids = [
          ...board.sketches.filter((s) => intersects(r, s)).map((s) => s.id),
          ...board.localTags.filter((t) => inRect(t, r)).map((t) => t.id),
          ...board.strokes.filter((s) => intersects(r, bbox(s.points))).map((s) => s.id),
        ];
        setState((s) => ({ selection: e.shiftKey ? [...new Set([...s.selection, ...ids])] : ids }));
        break;
      }
      case 'tagclick': {
        const t = d.tagId ? board.localTags.find((x) => x.id === d.tagId) : undefined;
        setTimeout(() => setTagDraft(t ? { x: t.x, y: t.y, id: t.id, text: t.text } : { x: d.at.x, y: d.at.y, text: '' }), 0);
        break;
      }
      case 'move':
        if (d.moved) commit('move');
        break;
      case 'resize':
        commit('resize');
        break;
    }
  }

  function saveTag() {
    if (!tagDraft) return;
    const text = tagDraft.text.trim();
    if (tagDraft.id) {
      updateBoard((b) => ({
        ...b,
        localTags: text ? b.localTags.map((t) => (t.id === tagDraft.id ? { ...t, text } : t)) : b.localTags.filter((t) => t.id !== tagDraft.id),
      }));
      commit(text ? 'edit local tag' : 'remove local tag');
    } else if (text) {
      updateBoard((b) => ({ ...b, localTags: [...b.localTags, { id: uid(), x: tagDraft.x, y: tagDraft.y, text }] }));
      commit('add local tag');
    }
    setTagDraft(null);
  }

  const vb = `${view.x} ${view.y} ${size.w / view.scale} ${size.h / view.scale}`;
  const inv = 1 / view.scale;
  const cursor = space || drag?.mode === 'pan' ? 'grab' : tool === 'select' ? 'default' : tool === 'tag' ? 'text' : 'crosshair';
  const selectedSet = useMemo(() => new Set(selection), [selection]);

  return (
    <div className="board-wrap" ref={wrapRef}>
      <svg
        ref={svgRef} className="board" viewBox={vb} style={{ cursor }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      >
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M40 0H0V40" fill="none" stroke="#e7e5e4" strokeWidth={1} />
          </pattern>
        </defs>
        <rect x={view.x} y={view.y} width={size.w / view.scale} height={size.h / view.scale} fill="url(#grid)" />

        {/* canvas: strokes */}
        <g opacity={showStrokes ? 1 : 0.12}>
          {board.strokes.map((s) => (
            <path key={s.id} data-kind="stroke" data-id={s.id} d={pointsToPath(s.points)} fill="none"
              stroke={selectedSet.has(s.id) ? '#2563eb' : s.color} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </g>

        {/* canvas: generated sketches */}
        {board.sketches.map((s) => (
          <g key={s.id} data-kind="sketch" data-id={s.id}>
            <rect x={s.x} y={s.y} width={s.w} height={s.h} fill="rgba(255,255,255,0.85)"
              stroke={s.error ? '#dc2626' : s.pending ? '#a8a29e' : 'rgba(0,0,0,0.06)'} strokeDasharray={s.pending ? '6 4' : undefined} strokeWidth={inv} rx={4} />
            {s.svgId && svgs[s.svgId] && (
              <image href={svgDataUri(svgs[s.svgId])} x={s.x} y={s.y} width={s.w} height={s.h} preserveAspectRatio="none" opacity={s.pending ? 0.35 : 1} />
            )}
            {s.pending && (
              <text x={s.x + s.w / 2} y={s.y + s.h / 2} textAnchor="middle" className="pending-text" fontSize={12 * inv}>generating…</text>
            )}
            {s.error && (
              <text x={s.x + 6} y={s.y + 16} fontSize={11 * inv} fill="#dc2626">error — select to retry</text>
            )}
          </g>
        ))}

        {/* local_tags */}
        {board.localTags.map((t) => {
          const w = (t.text.length * 7 + 18) * inv;
          return (
            <g key={t.id} data-kind="tag" data-id={t.id}>
              <circle cx={t.x} cy={t.y} r={4 * inv} fill="#7c3aed" />
              <rect x={t.x + 6 * inv} y={t.y - 11 * inv} width={w} height={22 * inv} rx={11 * inv}
                fill={selectedSet.has(t.id) ? '#ede9fe' : '#faf5ff'} stroke={selectedSet.has(t.id) ? '#2563eb' : '#c4b5fd'} strokeWidth={inv} />
              <text x={t.x + 15 * inv} y={t.y + 4 * inv} fontSize={12 * inv} fill="#5b21b6">{t.text}</text>
            </g>
          );
        })}

        {/* selection outlines + resize handle */}
        {board.sketches.filter((s) => selectedSet.has(s.id)).map((s) => (
          <g key={`sel-${s.id}`}>
            <rect x={s.x} y={s.y} width={s.w} height={s.h} fill="none" stroke="#2563eb" strokeWidth={2 * inv} pointerEvents="none" />
            {tool === 'select' && (
              <rect data-kind="handle" data-id={s.id} x={s.x + s.w - 5 * inv} y={s.y + s.h - 5 * inv} width={10 * inv} height={10 * inv} fill="#2563eb" style={{ cursor: 'nwse-resize' }} />
            )}
          </g>
        ))}

        {/* source_parts* for remix */}
        {parts.map((p) => {
          const s = board.sketches.find((k) => k.id === p.sketchId);
          if (!s) return null;
          return <rect key={p.id} x={s.x + p.crop.x * s.w} y={s.y + p.crop.y * s.h} width={p.crop.w * s.w} height={p.crop.h * s.h}
            fill="rgba(234,88,12,0.08)" stroke="#ea580c" strokeDasharray="5 3" strokeWidth={1.5 * inv} pointerEvents="none" />;
        })}

        {/* guide: the last path with its samples and tag_weights bars */}
        {guide && (
          <g pointerEvents="none">
            <path d={pointsToPath(guide.points)} fill="none" stroke={PATH_COLORS[guide.tool] ?? '#555'} strokeWidth={3 * inv} strokeDasharray={`${8 * inv} ${5 * inv}`} opacity={0.7} />
            {guide.samples.map((s, k) => (
              <g key={k}>
                <circle cx={s.p.x} cy={s.p.y} r={5 * inv} fill={PATH_COLORS[guide.tool] ?? '#555'} />
                <WeightBars p={s.p} inv={inv} weights={s.weights} note={s.note} />
              </g>
            ))}
          </g>
        )}

        {/* source_selection (P2) */}
        {sourceSelection && (
          <rect x={sourceSelection.x} y={sourceSelection.y} width={sourceSelection.w} height={sourceSelection.h}
            fill="rgba(37,99,235,0.05)" stroke="#2563eb" strokeDasharray="6 4" strokeWidth={1.5 * inv} pointerEvents="none" />
        )}

        {/* in-progress drags */}
        {drag && (drag.mode === 'stroke') && (
          <path d={pointsToPath(drag.points)} fill="none" stroke="#334155" strokeWidth={2.5} strokeLinecap="round" />
        )}
        {drag && drag.mode === 'path' && (
          <path d={pointsToPath(drag.points)} fill="none" stroke={PATH_COLORS[tool] ?? '#555'} strokeWidth={3 * inv} strokeLinecap="round" />
        )}
        {drag && (drag.mode === 'rect' || drag.mode === 'marquee') && (() => {
          const r = rectFromPoints(drag.start, drag.cur);
          const color = tool === 'lens' ? '#0d9488' : tool === 'remix' ? '#ea580c' : '#2563eb';
          return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={color} strokeDasharray="6 4" strokeWidth={1.5 * inv} />;
        })()}
      </svg>

      {/* P2 style_choice popover next to the selected region */}
      {sourceSelection && tool === 'generate' && (
        <div className="popover" style={{ left: toScreen(sourceSelection).left, top: toScreen({ x: 0, y: sourceSelection.y + sourceSelection.h }).top + 8 }}>
          <div className="popover-title">Style</div>
          <div className="chips">
            {STYLES.map((st) => (
              <button key={st} className={st === style ? 'chip on' : 'chip'} onClick={() => setState({ style: st })}>{st}</button>
            ))}
          </div>
          <div className="row">
            <button className="primary" onClick={() => runRegionGenerate(sourceSelection)}>Generate</button>
            <button onClick={() => setState({ sourceSelection: null })}>Cancel</button>
          </div>
        </div>
      )}

      {tagDraft && (
        <input
          className="tag-input" autoFocus value={tagDraft.text} placeholder="local tag…"
          style={toScreen(tagDraft)}
          onChange={(e) => setTagDraft({ ...tagDraft, text: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') saveTag(); if (e.key === 'Escape') setTagDraft(null); }}
          onBlur={saveTag}
        />
      )}

      <div className="zoom">
        <button onClick={() => setView((v) => ({ ...v, scale: Math.min(4, v.scale * 1.2) }))}>+</button>
        <span>{Math.round(view.scale * 100)}%</span>
        <button onClick={() => setView((v) => ({ ...v, scale: Math.max(0.2, v.scale / 1.2) }))}>−</button>
        <button onClick={() => setView({ x: 0, y: 0, scale: 1 })}>reset</button>
      </div>
      {PATH_TOOLS.includes(tool) && guide && (
        <button className="clear-guide" onClick={() => setState({ guide: null })}>hide path</button>
      )}
    </div>
  );
}

function WeightBars({ p, inv, weights, note }: { p: Point; inv: number; weights?: { tag: string; weight: number }[]; note?: string }) {
  const x = p.x + 10 * inv, y = p.y + 10 * inv;
  if (note) return <text x={x} y={y + 10 * inv} fontSize={11 * inv} fill="#44403c" className="halo">{note}</text>;
  if (!weights?.length) return null;
  return (
    <g>
      {weights.map((w, k) => (
        <g key={w.tag} transform={`translate(${x} ${y + k * 14 * inv})`}>
          <rect width={60 * inv} height={9 * inv} fill="#f5f5f4" stroke="#d6d3d1" strokeWidth={0.5 * inv} />
          <rect width={60 * w.weight * inv} height={9 * inv} fill="#a78bfa" />
          <text x={64 * inv} y={8 * inv} fontSize={10 * inv} fill="#44403c" className="halo">{w.tag} {Math.round(w.weight * 100)}%</text>
        </g>
      ))}
    </g>
  );
}

export function deleteSelection() {
  const { selection } = getState();
  const sel = new Set(selection);
  updateBoard((b) => ({
    ...b,
    sketches: b.sketches.filter((s) => !sel.has(s.id)),
    localTags: b.localTags.filter((t) => !sel.has(t.id)),
    strokes: b.strokes.filter((s) => !sel.has(s.id)),
  }));
  setState({ selection: [] });
  commit('delete');
}
