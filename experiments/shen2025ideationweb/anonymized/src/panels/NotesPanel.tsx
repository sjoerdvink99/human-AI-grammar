// Process 9: (r25_1 note + r4 graph as context) → [human modify] → (r25_2 note)
// Notes are copies extracted from the graph (process 8); editing them does not write back to the graph.
import type { IdeaGraph, NoteRecord } from "../../shared/types";
import { findNode } from "../../shared/tools";
import { KIND_COLORS } from "../GraphView";

interface Props {
  notes: NoteRecord[];
  setNotes(f: (ns: NoteRecord[]) => NoteRecord[]): void;
  graph: IdeaGraph | null;
  onFocus(nodeId: string): void;
}

export function NotesPanel({ notes, setNotes, graph, onFocus }: Props) {
  const update = (id: string, patch: Partial<NoteRecord>) =>
    setNotes((ns) => ns.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n)));

  return (
    <section className="panel notes">
      <h3>Notes {notes.length > 0 && <span className="count">{notes.length}</span>}</h3>
      {notes.length === 0 && <p className="hint">Use “Extract to notes” on a selected node to keep it here and write about it.</p>}
      {notes.map((n) => {
        const live = graph && findNode(graph, n.nodeId);
        return (
          <article key={n.id} className="note" style={{ borderLeftColor: KIND_COLORS[n.kind] ?? "#6b7280" }}>
            <input className="note-title" value={n.title} onChange={(e) => update(n.id, { title: e.target.value })} aria-label="Note title" />
            <div className="meta">
              {n.kind}
              {n.parentTitle && <> · under “{n.parentTitle}”</>}
              {live ? (
                <button className="link" onClick={() => onFocus(n.nodeId)}>show on map</button>
              ) : (
                <span className="muted"> · node no longer on map</span>
              )}
            </div>
            <textarea rows={2} value={n.description} onChange={(e) => update(n.id, { description: e.target.value })} aria-label="Description" />
            {n.neighbors.length > 0 && (
              <ul className="neighbors">
                {n.neighbors.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
            )}
            <textarea rows={3} placeholder="Your notes…" value={n.text} onChange={(e) => update(n.id, { text: e.target.value })} aria-label="Your notes" />
            <div className="note-foot">
              <span className="muted">edited {new Date(n.updatedAt).toLocaleTimeString()}</span>
            </div>
          </article>
        );
      })}
    </section>
  );
}
