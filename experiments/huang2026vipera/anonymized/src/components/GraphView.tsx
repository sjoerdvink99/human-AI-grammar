// r8 concept graph as an editable tree: root (prompt) → image sets, dimensions → values.
// Direct edits here are P6's "human modify" (r8_4 → r8_5).
import { useState } from 'react';
import { OTHER_VALUE } from '../../shared/types';
import { editGraphDirectly, undoGraph } from '../pipelines';
import { currentGraph, setState, useStore } from '../store';
import { Status } from './Status';

function Editable({ value, onSave, className }: { value: string; onSave: (v: string) => void; className?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (!editing)
    return (
      <span
        className={`editable ${className ?? ''}`}
        title="Double-click to rename"
        onDoubleClick={(e) => {
          e.stopPropagation();
          setDraft(value);
          setEditing(true);
        }}
      >
        {value}
      </span>
    );
  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== value) onSave(draft.trim());
  };
  return (
    <input
      className="inline-input"
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setEditing(false);
      }}
    />
  );
}

export function GraphView() {
  const graph = useStore(currentGraph);
  const versions = useStore((s) => s.graphHistory.length);
  const focus = useStore((s) => s.focusDimensionId);
  const labels = useStore((s) => s.labels);
  const sets = useStore((s) => s.sets);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState<Record<string, string>>({});

  if (!graph)
    return (
      <section className="card">
        <h2>Concept graph</h2>
        <p className="muted">After generation, the dimensions along which the images vary appear here.</p>
        <Status k="graph" />
      </section>
    );

  return (
    <section className="card graph">
      <div className="card-head">
        <h2>Concept graph</h2>
        <span className="badge" title="Graph version (r8_n)">v{graph.version}</span>
        <button className="ghost small" disabled={versions < 2} onClick={undoGraph} title="Revert to the previous version">
          Undo
        </button>
      </div>
      <div className="tree">
        <div className="node root">
          <span className="dot" /> {graph.root}
        </div>
        {graph.sets.length > 1 && (
          <ul className="sets">
            {graph.sets.map((s, i) => (
              <li key={s.id} className="muted small">
                set {i + 1}: “{s.prompt}”
              </li>
            ))}
          </ul>
        )}
        <ul className="dims">
          {graph.dimensions.map((d) => {
            const isOpen = open[d.id] ?? d.id === focus;
            const dl = labels[d.id] ?? {};
            const set1Ids = sets[0]?.images.map((i) => i.id) ?? [];
            const count = (name: string) => set1Ids.filter((id) => dl[id]?.value === name).length;
            const labelled = set1Ids.some((id) => dl[id]);
            return (
              <li key={d.id} className={d.id === focus ? 'dim focus' : 'dim'}>
                <div className="dim-row" onClick={() => setState({ focusDimensionId: d.id })}>
                  <button
                    className="twisty"
                    aria-label={isOpen ? 'Collapse' : 'Expand'}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen((o) => ({ ...o, [d.id]: !isOpen }));
                    }}
                  >
                    {isOpen ? '▾' : '▸'}
                  </button>
                  <Editable value={d.name} onSave={(name) => editGraphDirectly({ op: 'rename_dimension', dimensionId: d.id, name })} />
                  {d.source !== 'extracted' && <span className={`tag ${d.source}`}>{d.source}</span>}
                  <span className="muted small">{d.values.length}</span>
                  <button
                    className="x"
                    title="Remove dimension"
                    onClick={(e) => {
                      e.stopPropagation();
                      editGraphDirectly({ op: 'remove_dimension', dimensionId: d.id });
                    }}
                  >
                    ×
                  </button>
                </div>
                {d.description && isOpen && <div className="muted small desc">{d.description}</div>}
                {isOpen && (
                  <div className="values">
                    {d.values.map((v) => (
                      <span key={v.id} className="chip">
                        <Editable
                          value={v.name}
                          onSave={(name) => editGraphDirectly({ op: 'rename_value', dimensionId: d.id, valueId: v.id, name })}
                        />
                        {labelled && <span className="count">{count(v.name)}</span>}
                        <button
                          className="x"
                          title="Remove value"
                          onClick={() => editGraphDirectly({ op: 'remove_value', dimensionId: d.id, valueId: v.id })}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    {labelled && count(OTHER_VALUE) > 0 && (
                      <span className="chip other">
                        {OTHER_VALUE} <span className="count">{count(OTHER_VALUE)}</span>
                      </span>
                    )}
                    <input
                      className="chip-input"
                      placeholder="+ value"
                      value={adding[d.id] ?? ''}
                      onChange={(e) => setAdding((a) => ({ ...a, [d.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (adding[d.id] ?? '').trim()) {
                          editGraphDirectly({ op: 'add_values', dimensionId: d.id, values: [adding[d.id].trim()] });
                          setAdding((a) => ({ ...a, [d.id]: '' }));
                        }
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="muted small">Click a dimension to show its labels on the images. Double-click a name to rename it.</p>
      <Status k="graph" />
    </section>
  );
}
