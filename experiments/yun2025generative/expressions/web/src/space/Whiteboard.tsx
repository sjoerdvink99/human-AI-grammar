import { useRef, useState } from 'react';
import type { SpacePage, Whiteboard as Board } from '../../../shared/types';
import { api } from '../api';

const NOTE_W = 180;
const NOTE_H = 130;

/** insights_whiteboard (spatial): topic frames + draggable sticky notes */
export default function Whiteboard({ board, pages, onChange }: { board: Board; pages: SpacePage[]; onChange: (b: Board) => void }) {
  const [zoom, setZoom] = useState(0.85);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const pos = (id: string, x: number, y: number) => positions[id] ?? { x, y };

  const onDown = (e: React.PointerEvent, id: string, x: number, y: number) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id, dx: e.clientX / zoom - x, dy: e.clientY / zoom - y };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setPositions((p) => ({ ...p, [d.id]: { x: Math.max(0, e.clientX / zoom - d.dx), y: Math.max(0, e.clientY / zoom - d.dy) } }));
  };
  const onUp = async () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !positions[d.id]) return;
    const b = await api<Board>(`/api/space/boards/${board.id}/notes`, { method: 'PUT', body: { notes: [{ id: d.id, ...positions[d.id] }] } });
    onChange(b);
  };

  const title = (id: string) => pages.find((p) => p.id === id)?.title ?? 'deleted page';
  return (
    <div className="whiteboard-wrap">
      <div className="row zoom">
        <button className="small" onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))} aria-label="Zoom out">−</button>
        <span className="small muted">{Math.round(zoom * 100)}%</span>
        <button className="small" onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))} aria-label="Zoom in">+</button>
        <span className="small muted">Drag notes to rearrange.</span>
      </div>
      <div className="whiteboard" onPointerMove={onMove} onPointerUp={onUp}>
        <div className="canvas" style={{ width: board.width * zoom, height: board.height * zoom }}>
          <div style={{ transform: `scale(${zoom})`, transformOrigin: '0 0', width: board.width, height: board.height, position: 'relative' }}>
            <div className="board-summary" style={{ left: board.summaryBox.x, top: board.summaryBox.y, width: board.summaryBox.w }}>
              <div className="board-summary-label">Summary</div>
              {board.topicSummary}
            </div>
            {board.groups.map((g) => (
              <div key={g.topic} className="frame" style={{ left: g.x, top: g.y, width: g.w, height: g.h, borderColor: g.color }}>
                <div className="frame-title">{g.topic}</div>
              </div>
            ))}
            {board.notes.map((n) => {
              const p = pos(n.id, n.x, n.y);
              return (
                <div
                  key={n.id}
                  className="sticky"
                  style={{ left: p.x, top: p.y, width: NOTE_W, minHeight: NOTE_H, background: n.color }}
                  onPointerDown={(e) => onDown(e, n.id, p.x, p.y)}
                >
                  <div className="sticky-text">{n.text}</div>
                  {!!n.pageIds.length && <div className="sticky-src" title={n.pageIds.map(title).join(', ')}>{n.pageIds.map(title).join(' · ')}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
