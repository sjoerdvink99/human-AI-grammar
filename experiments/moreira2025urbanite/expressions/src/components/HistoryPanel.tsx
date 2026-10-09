// Process 12: history (artifact graph) of dataflow snapshots; select a revision and restore it.
import { useState } from 'react';
import { useStore } from '../store';
import type { Snapshot } from '../../shared/types';

export function HistoryPanel() {
  const history = useStore((s) => s.history);
  const restore = useStore((s) => s.restore);
  const [selected, setSelected] = useState<string | null>(null);
  if (!history.snapshots.length) return null;

  // Lay the history tree out as an indented outline (children under parents, branches indented).
  const children = new Map<string | null, Snapshot[]>();
  for (const s of history.snapshots) children.set(s.parentId, [...(children.get(s.parentId) ?? []), s]);
  const rows: { s: Snapshot; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    const kids = children.get(parent) ?? [];
    kids.forEach((k, i) => {
      rows.push({ s: k, depth: depth + (i > 0 ? 1 : 0) });
      walk(k.id, depth + (i > 0 ? 1 : 0));
    });
  };
  walk(null, 0);
  const sel = history.snapshots.find((s) => s.id === selected);

  return (
    <section className="panel">
      <h3>History <span className="muted small">{history.snapshots.length} revisions</span></h3>
      <ul className="history">
        {rows.slice().reverse().map(({ s, depth }) => (
          <li
            key={s.id}
            style={{ paddingLeft: depth * 14 }}
            className={[s.id === history.headId ? 'head' : '', s.id === selected ? 'sel' : ''].join(' ')}
            onClick={() => setSelected(s.id)}
          >
            <span className="dot" />
            <span className="small">{s.label}</span>
            <span className="muted small"> · {new Date(s.time).toLocaleTimeString()} · {s.dataflow.nodes.length} nodes</span>
          </li>
        ))}
      </ul>
      {sel && (
        <div className="row">
          <button disabled={sel.id === history.headId} onClick={() => { restore(sel.id); setSelected(null); }}>
            Restore “{sel.label}”
          </button>
        </div>
      )}
    </section>
  );
}
