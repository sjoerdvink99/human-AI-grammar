// r17 board (the user's own graph). Process 5: [human modify] — drag, rename, add, delete, link, unlink.
import { useRef, useState } from 'react';
import type { Board as B, GraphEdge } from '../shared/types';
import { PALETTE } from './layout';

const W = 560, H = 380;

interface Props {
  board: B;
  version: number;
  canUndo: boolean;
  onChange: (b: B) => void;               // structural edit → new version of r17
  onMove: (id: string, x: number, y: number) => void; // layout only, same version
  onUndo: () => void;
}

const edgeKey = (e: GraphEdge) => `${e.source}|${e.target}`;

export function Board({ board, version, canUndo, onChange, onMove, onUndo }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [rename, setRename] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const drag = useRef<{ id: string; moved: boolean } | null>(null);

  const pos = (id: string) => {
    const n = board.nodes.find((x) => x.id === id);
    return { x: n?.x ?? W / 2, y: n?.y ?? H / 2 };
  };

  function toLocal(ev: React.PointerEvent) {
    const pt = svg.current!.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: Math.max(30, Math.min(W - 30, p.x)), y: Math.max(20, Math.min(H - 20, p.y)) };
  }

  function clickNode(id: string) {
    if (linking && sel && sel !== id) {
      const exists = board.edges.some((e) => (e.source === sel && e.target === id) || (e.source === id && e.target === sel));
      if (!exists) onChange({ ...board, edges: [...board.edges, { source: sel, target: id, weight: 1 }] });
      setLinking(false);
      return;
    }
    setSel(id); setSelEdge(null); setLinking(false);
    setRename(board.nodes.find((n) => n.id === id)?.label ?? '');
  }

  function doRename() {
    if (!sel || !rename.trim()) return;
    onChange({ ...board, nodes: board.nodes.map((n) => (n.id === sel ? { ...n, label: rename.trim() } : n)) });
  }
  function doDelete() {
    if (sel) {
      onChange({ nodes: board.nodes.filter((n) => n.id !== sel), edges: board.edges.filter((e) => e.source !== sel && e.target !== sel) });
      setSel(null);
    } else if (selEdge) {
      onChange({ ...board, edges: board.edges.filter((e) => edgeKey(e) !== selEdge) });
      setSelEdge(null);
    }
  }
  function doAdd() {
    const label = newLabel.trim();
    if (!label) return;
    const id = `user:${label.toLowerCase()}:${Date.now().toString(36)}`;
    onChange({ ...board, nodes: [...board.nodes, { id, label, x: W / 2 + (Math.random() - 0.5) * 120, y: H / 2 + (Math.random() - 0.5) * 80 }] });
    setNewLabel('');
  }

  return (
    <div className="board">
      <div className="toolbar">
        <span className="ver">board v{version}</span>
        <button onClick={onUndo} disabled={!canUndo}>Undo</button>
        <input placeholder="New concept…" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doAdd()} />
        <button onClick={doAdd} disabled={!newLabel.trim()}>Add</button>
      </div>
      {(sel || selEdge) && (
        <div className="toolbar sel-tools">
          {sel && <>
            <input value={rename} onChange={(e) => setRename(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doRename()} />
            <button onClick={doRename}>Rename</button>
            <button className={linking ? 'active' : ''} onClick={() => setLinking(!linking)}>{linking ? 'Click a node to link…' : 'Link to…'}</button>
          </>}
          <button onClick={doDelete}>{sel ? 'Delete concept' : 'Remove link'}</button>
          <button onClick={() => { setSel(null); setSelEdge(null); setLinking(false); }}>Done</button>
        </div>
      )}
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="graph board-svg"
        onPointerMove={(ev) => { if (drag.current) { drag.current.moved = true; const p = toLocal(ev); onMove(drag.current.id, p.x, p.y); } }}
        onPointerUp={() => { drag.current = null; }}
        onPointerLeave={() => { drag.current = null; }}
        onClick={(ev) => { if (ev.target === svg.current) { setSel(null); setSelEdge(null); setLinking(false); } }}>
        {board.nodes.length === 0 && <text x={W / 2} y={H / 2} textAnchor="middle" className="placeholder">Shift-click concepts on the map, then "Add to board".</text>}
        {board.edges.map((e) => {
          const a = pos(e.source), b = pos(e.target), k = edgeKey(e);
          return (
            <g key={k} onClick={() => { setSelEdge(k); setSel(null); setLinking(false); }} className="board-edge">
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="hit" />
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={selEdge === k ? 'edge sel' : 'edge'} />
            </g>
          );
        })}
        {board.nodes.map((n) => {
          const p = pos(n.id);
          const w = Math.max(60, n.label.length * 7 + 18);
          return (
            <g key={n.id} transform={`translate(${p.x},${p.y})`} className={`board-node ${sel === n.id ? 'sel' : ''}`}
              onPointerDown={(ev) => { ev.stopPropagation(); drag.current = { id: n.id, moved: false }; }}
              onClick={(ev) => { ev.stopPropagation(); clickNode(n.id); }}>
              <rect x={-w / 2} y={-14} width={w} height={28} rx={14} stroke={n.cluster != null ? PALETTE[n.cluster % PALETTE.length] : '#555'} />
              <text textAnchor="middle" y={4}>{n.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
