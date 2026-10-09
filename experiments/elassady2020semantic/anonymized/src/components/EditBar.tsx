import { clusterColor } from '../lib/colors';
import type { ClusterEditOp, ClusterTree, Doc } from '../lib/types';

interface Props {
  tree: ClusterTree;
  selection: string[]; // r17
  docById: Map<string, Doc>;
  canUndo: boolean;
  onEdit: (op: ClusterEditOp) => void; // [human specify] r18 → [tool_4 modify]
  onUndo: () => void;
  onClear: () => void;
}

/** P3: move the documents selected on the map to another cluster or a new one. */
export function EditBar({ tree, selection, docById, canUndo, onEdit, onUndo, onClear }: Props) {
  return (
    <div className="editbar">
      {selection.length === 0 ? (
        <span className="muted small">Click, shift-click or drag on the map to select documents, then move them.</span>
      ) : (
        <>
          <span className="small">
            <strong>{selection.length}</strong> selected
            {selection.length === 1 && <> — “{docById.get(selection[0])?.text.slice(0, 60)}…”</>}
          </span>
          <span className="small muted">Move to</span>
          {tree.clusters.map((c) => (
            <button key={c.id} className="chip-btn" onClick={() => onEdit({ kind: 'move', to: c.id })}>
              <span className="swatch" style={{ background: clusterColor(c.id) }} />
              {c.name}
            </button>
          ))}
          <button className="chip-btn" onClick={() => onEdit({ kind: 'new' })}>+ new cluster</button>
          <button className="link" onClick={onClear}>clear</button>
        </>
      )}
      <span className="spacer" />
      <button className="ghost" disabled={!canUndo} onClick={onUndo}>Undo edit</button>
    </div>
  );
}
