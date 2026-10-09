// tool_4: the interactive reference and keyword canvas (mood_board). Human modify = drag / remove;
// human select = click keyword notes (merge_keywords) and an image's "Use layout" (selected_arrangement).
import { useRef, useState } from 'react';
import type { Action, BoardState, ImageItem, KeywordItem } from './state.ts';
import { ArrangementOverlay } from './ArrangementOverlay.tsx';

interface Props {
  state: BoardState;
  dispatch: (a: Action) => void;
}

export function MoodBoard({ state, dispatch }: Props) {
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean; startX: number; startY: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const onPointerDown = (e: React.PointerEvent, id: string, x: number, y: number) => {
    if ((e.target as HTMLElement).closest('button,input')) return;
    const rect = boardRef.current!.getBoundingClientRect();
    drag.current = { id, dx: e.clientX - rect.left - x, dy: e.clientY - rect.top - y, moved: false, startX: e.clientX, startY: e.clientY };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.startX) + Math.abs(e.clientY - d.startY) > 4) d.moved = true;
    if (!d.moved) return;
    const rect = boardRef.current!.getBoundingClientRect();
    dispatch({ type: 'move', id: d.id, x: e.clientX - rect.left - d.dx, y: e.clientY - rect.top - d.dy });
  };
  const onPointerUp = (item: KeywordItem | ImageItem) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && item.kind === 'keyword') dispatch({ type: 'toggleSelect', id: item.id });
  };

  return (
    <div className="board-scroll">
      <div className="board" ref={boardRef} onPointerMove={onPointerMove}>
        {state.items.length === 0 && (
          <div className="board-empty">
            Your mood board is empty. Import a reference image from the panel on the right to start.
          </div>
        )}
        {state.items.map((item) =>
          item.kind === 'image' ? (
            <ImageCard
              key={item.id}
              item={item}
              arrangementSelected={state.selectedArrangementRef === item.reference.id}
              dispatch={dispatch}
              onPointerDown={(e) => onPointerDown(e, item.id, item.x, item.y)}
              onPointerUp={() => onPointerUp(item)}
            />
          ) : (
            <div
              key={item.id}
              className={`note note-${item.source} ${state.selection.includes(item.id) ? 'selected' : ''}`}
              style={{ left: item.x, top: item.y }}
              onPointerDown={(e) => onPointerDown(e, item.id, item.x, item.y)}
              onPointerUp={() => onPointerUp(item)}
              title={`${item.source} keyword — click to select, drag to move`}
            >
              {state.selection.includes(item.id) && <span className="check">✓</span>}
              {item.text}
              <button className="note-x" onClick={() => dispatch({ type: 'remove', id: item.id })} aria-label="Remove keyword">
                ×
              </button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function ImageCard({
  item,
  arrangementSelected,
  dispatch,
  onPointerDown,
  onPointerUp,
}: {
  item: ImageItem;
  arrangementSelected: boolean;
  dispatch: (a: Action) => void;
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  // Process 3: human specify a manual keyword for this reference.
  const submit = () => {
    if (note.trim()) dispatch({ type: 'composeKeywords', texts: [note], source: 'manual', refId: item.reference.id });
    setNote('');
    setNoteOpen(false);
  };
  return (
    <div
      className={`image-card ${arrangementSelected ? 'arr-selected' : ''}`}
      style={{ left: item.x, top: item.y, width: item.w }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      <div className="image-wrap" style={{ height: item.h }}>
        <img src={item.reference.url} alt={item.captions.find((c) => c.region === 'whole')?.text ?? item.reference.name} draggable={false} />
        {(item.showArrangement || arrangementSelected) && <ArrangementOverlay boxes={item.arrangement.boxes} />}
      </div>
      <div className="image-actions">
        <button onClick={() => dispatch({ type: 'toggleOverlay', id: item.id })} title="Show the extracted arrangement">
          {item.showArrangement ? 'Hide layout' : 'Show layout'}
        </button>
        <button
          className={arrangementSelected ? 'primary' : ''}
          onClick={() => dispatch({ type: 'selectArrangement', refId: arrangementSelected ? null : item.reference.id })}
          title="Use this reference's arrangement when merging"
          disabled={!item.arrangement.boxes.length}
        >
          {arrangementSelected ? '✓ Layout chosen' : 'Use layout'}
        </button>
        <button onClick={() => setNoteOpen((o) => !o)} title="Add a keyword note to this reference">
          + Note
        </button>
        <button onClick={() => dispatch({ type: 'remove', id: item.id })} title="Remove reference" aria-label="Remove reference">
          ×
        </button>
      </div>
      {noteOpen && (
        <form
          className="note-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Type a keyword…" maxLength={40} />
          <button type="submit" className="primary">
            Add
          </button>
        </form>
      )}
    </div>
  );
}
