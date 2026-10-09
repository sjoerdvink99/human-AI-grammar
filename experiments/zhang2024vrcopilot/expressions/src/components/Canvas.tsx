// The main spatial view: a top-down floor plan of the active workspace's room.
// Hosts the spatial human operations: select location (P1), compose catalog item (P2),
// modify layouts (P3, P6), draw areas and modify wireframes (P5), select furniture to copy (P8).
import { useRef, useState, type Dispatch } from 'react';
import type { FurnitureSpec } from '../../shared/schemas';
import { activeWorkspace, currentLayoutKey, type Action, type AppState } from '../store';
import { footprint, placeAt } from '../tools';
import { ZONE_COLORS, type FurnitureItem, type Point, type Zone } from '../types';
import { FurnitureShape } from './FurnitureShape';

const M = 45; // margin around the room, cm

type Drag =
  | { kind: 'items'; start: Point; orig: Map<string, Point>; moved: boolean }
  | { kind: 'zone'; id: string; start: Point; orig: Zone }
  | { kind: 'resize'; id: string; start: Point; orig: Zone }
  | { kind: 'draw'; start: Point; current: Point }
  | { kind: 'floor'; start: Point; moved: boolean };

export function Canvas({ state, dispatch }: { state: AppState; dispatch: Dispatch<Action> }) {
  const ws = activeWorkspace(state);
  const { room } = ws;
  const key = currentLayoutKey(state);
  const items: FurnitureItem[] = key ? ws[key] : [];
  const editingZones = state.mode === 'wireframe' && state.wireStage === 'zones';
  const showZones = state.mode === 'wireframe';
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const toRoom = (e: { clientX: number; clientY: number }): Point => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const inRoom = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= room.width && p.y <= room.depth;
  const clampPt = (p: Point) => ({ x: Math.max(0, Math.min(room.width, p.x)), y: Math.max(0, Math.min(room.depth, p.y)) });

  const onItemDown = (e: React.PointerEvent, item: FurnitureItem) => {
    if (!key) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    let sel = state.selection;
    if (e.shiftKey || e.metaKey) {
      sel = sel.includes(item.id) ? sel.filter((i) => i !== item.id) : [...sel, item.id];
      dispatch({ type: 'selectItems', ids: sel });
      return;
    }
    if (!sel.includes(item.id)) {
      sel = [item.id];
      dispatch({ type: 'selectItems', ids: sel });
    }
    const orig = new Map(items.filter((i) => sel.includes(i.id)).map((i) => [i.id, { x: i.x, y: i.y }]));
    setDrag({ kind: 'items', start: toRoom(e), orig, moved: false });
  };

  const onZoneDown = (e: React.PointerEvent, z: Zone, resize = false) => {
    if (!editingZones) return;
    e.stopPropagation();
    dispatch({ type: 'selectZone', id: z.id });
    setDrag({ kind: resize ? 'resize' : 'zone', id: z.id, start: toRoom(e), orig: z });
  };

  const onBgDown = (e: React.PointerEvent) => {
    const p = toRoom(e);
    if (editingZones) {
      if (!inRoom(p)) return;
      setDrag({ kind: 'draw', start: p, current: p });
      return;
    }
    setDrag({ kind: 'floor', start: p, moved: false });
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = toRoom(e);
    const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
    if (drag.kind === 'items' && key) {
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      for (const [id, o] of drag.orig) dispatch({ type: 'updateItem', key, id, patch: { x: o.x + dx, y: o.y + dy } });
    } else if (drag.kind === 'zone') {
      dispatch({ type: 'updateZone', id: drag.id, patch: { x: drag.orig.x + dx, y: drag.orig.y + dy } });
    } else if (drag.kind === 'resize') {
      dispatch({ type: 'updateZone', id: drag.id, patch: { width: drag.orig.width + dx, depth: drag.orig.depth + dy } });
    } else if (drag.kind === 'draw') {
      setDrag({ ...drag, current: clampPt(p) });
    } else if (drag.kind === 'floor') {
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
    }
  };

  const onUp = () => {
    if (!drag) return;
    if (drag.kind === 'draw') {
      const r = rectOf(drag.start, drag.current);
      if (r.width >= 30 && r.depth >= 30) dispatch({ type: 'setDrawnArea', area: r }); // drawn_area
      else dispatch({ type: 'selectZone', id: null });
    } else if (drag.kind === 'floor' && !drag.moved) {
      const p = drag.start;
      if (state.mode === 'manual' && inRoom(p)) {
        if (state.catalogChoice) {
          // P2 human compose: catalog_choice → manual_layout
          dispatch({ type: 'addItems', key: 'manualLayout', items: [placeAt(state.catalogChoice, p, room)] });
          dispatch({ type: 'setCatalogChoice', spec: null });
        } else {
          dispatch({ type: 'setLocation', location: { x: Math.round(p.x), y: Math.round(p.y) } }); // P1 location
          dispatch({ type: 'selectItems', ids: [] });
        }
      } else {
        dispatch({ type: 'selectItems', ids: [] });
      }
    }
    setDrag(null);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (state.mode !== 'manual') return;
    const raw = e.dataTransfer.getData('application/x-furniture');
    if (!raw) return;
    const spec = JSON.parse(raw) as FurnitureSpec;
    const p = toRoom(e);
    if (!inRoom(p)) return;
    dispatch({ type: 'addItems', key: 'manualLayout', items: [placeAt(spec, p, room)] });
    dispatch({ type: 'setCatalogChoice', spec: null });
  };

  const gridLines = [];
  for (let x = 50; x < room.width; x += 50) gridLines.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={room.depth} className={x % 100 ? 'grid minor' : 'grid'} />);
  for (let y = 50; y < room.depth; y += 50) gridLines.push(<line key={`y${y}`} x1={0} y1={y} x2={room.width} y2={y} className={y % 100 ? 'grid minor' : 'grid'} />);

  const drawRect = drag?.kind === 'draw' ? rectOf(drag.start, drag.current) : null;
  const cursor = editingZones ? 'crosshair' : state.mode === 'manual' ? (state.catalogChoice ? 'copy' : 'crosshair') : 'default';

  return (
    <svg
      ref={svgRef}
      className="canvas"
      viewBox={`${-M} ${-M} ${room.width + 2 * M} ${room.depth + 2 * M}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ cursor }}
      onPointerDown={onBgDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <rect x={0} y={0} width={room.width} height={room.depth} className="floor" />
      {gridLines}
      <rect x={0} y={0} width={room.width} height={room.depth} className="wall" />
      <text x={room.width / 2} y={-16} className="dim">{(room.width / 100).toFixed(2)} m</text>
      <text x={-16} y={room.depth / 2} className="dim" transform={`rotate(-90 ${-16} ${room.depth / 2})`}>{(room.depth / 100).toFixed(2)} m</text>

      {showZones &&
        ws.wireframes.map((z) => {
          const sel = editingZones && state.selectedZoneId === z.id;
          const col = ZONE_COLORS[z.type];
          return (
            <g key={z.id} opacity={editingZones ? 1 : 0.35} pointerEvents={editingZones ? 'auto' : 'none'}>
              <rect
                x={z.x} y={z.y} width={z.width} height={z.depth} rx={6}
                fill={col} fillOpacity={0.28} stroke={col} strokeWidth={sel ? 4 : 2}
                strokeDasharray={z.source === 'drawn' ? '10 6' : undefined}
                onPointerDown={(e) => onZoneDown(e, z)}
                style={{ cursor: editingZones ? 'move' : undefined }}
              />
              <text x={z.x + 8} y={z.y + 20} className="zone-label" fill={shadeText(col)}>{z.label}</text>
              {z.label !== z.type && <text x={z.x + 8} y={z.y + 36} className="zone-type">{z.type}</text>}
              {sel && (
                <rect x={z.x + z.width - 12} y={z.y + z.depth - 12} width={16} height={16} className="handle"
                  onPointerDown={(e) => onZoneDown(e, z, true)} />
              )}
            </g>
          );
        })}

      {items.map((i) => {
        const sel = state.selection.includes(i.id);
        const { w, d } = footprint(i);
        return (
          <g key={i.id} transform={`translate(${i.x} ${i.y})`} onPointerDown={(e) => onItemDown(e, i)} style={{ cursor: 'move' }}>
            <title>{`${i.name} — ${i.width}×${i.depth} cm, ${i.style}`}</title>
            <g transform={`rotate(${i.rotation})`}>
              <FurnitureShape spec={i} />
            </g>
            {sel && <rect x={-w / 2 - 4} y={-d / 2 - 4} width={w + 8} height={d + 8} className="sel" />}
          </g>
        );
      })}

      {state.mode === 'manual' && state.location && (
        <g transform={`translate(${state.location.x} ${state.location.y})`} pointerEvents="none" className="location">
          <circle r={14} />
          <circle r={4} className="dot" />
          <line x1={-24} x2={-16} y1={0} y2={0} /><line x1={16} x2={24} y1={0} y2={0} />
          <line y1={-24} y2={-16} x1={0} x2={0} /><line y1={16} y2={24} x1={0} x2={0} />
        </g>
      )}

      {(drawRect || (editingZones && state.drawnArea)) && (() => {
        const r = drawRect ?? state.drawnArea!;
        return <rect x={r.x} y={r.y} width={r.width} height={r.depth} className="drawn" pointerEvents="none" />;
      })()}
    </svg>
  );
}

function rectOf(a: Point, b: Point) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), depth: Math.abs(a.y - b.y) };
}
function shadeText(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.55);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
