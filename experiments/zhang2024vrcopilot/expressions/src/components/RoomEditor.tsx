// room: artifact spatial — the room's dimensions, editable.
import { useEffect, useState, type Dispatch } from 'react';
import { activeWorkspace, type Action, type AppState } from '../store';

export function RoomEditor({ state, dispatch }: { state: AppState; dispatch: Dispatch<Action> }) {
  const { room } = activeWorkspace(state);
  const [w, setW] = useState(String(room.width / 100));
  const [d, setD] = useState(String(room.depth / 100));
  useEffect(() => {
    setW(String(room.width / 100));
    setD(String(room.depth / 100));
  }, [room.width, room.depth]);
  const apply = () => {
    const width = parseFloat(w) * 100, depth = parseFloat(d) * 100;
    if (width > 0 && depth > 0) dispatch({ type: 'setRoom', room: { width, depth } });
  };
  return (
    <div className="room-editor">
      <label>Width <input type="number" step="0.1" min="1.5" value={w} onChange={(e) => setW(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && apply()} /> m</label>
      <label>Depth <input type="number" step="0.1" min="1.5" value={d} onChange={(e) => setD(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && apply()} /> m</label>
    </div>
  );
}
