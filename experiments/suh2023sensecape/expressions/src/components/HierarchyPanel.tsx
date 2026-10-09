import { useState } from 'react';
import { addChildCanvas, addCommonParent, addIndependentCanvas, addParentCanvas, generateChildCanvas } from '../actions';
import { useStore } from '../store';
import { branchIds, childrenOf, rootOf } from '../tools';
import type { Canvas } from '../types';

/** The hierarchy (artifact graph) as an outline. Processes 16–20 and 22. */
export function HierarchyPanel() {
  const canvases = useStore((s) => s.canvases);
  const activeId = useStore((s) => s.activeId);
  const roots = childrenOf(canvases, null);
  const activeRoot = canvases[rootOf(canvases, activeId)];
  const reset = useStore((s) => s.reset);

  return (
    <aside className="hierarchy">
      <h2>Canvases</h2>
      <ul className="tree">
        {roots.map((c) => <TreeItem key={c.id} canvas={c} depth={0} />)}
      </ul>

      <div className="hier-forms">
        <TopicForm
          label={`Add a broader topic above “${activeRoot?.topic}”`}
          placeholder="Broader topic…"
          onSubmit={(t) => useStore.getState().setActive(addParentCanvas(t))}
        />
        <TopicForm label="New independent canvas" placeholder="Topic…" onSubmit={(t) => useStore.getState().setActive(addIndependentCanvas(t))} />
        {roots.length > 1 && (
          <TopicForm
            label={`Group all ${roots.length} top-level canvases under a common topic`}
            placeholder="Common topic…"
            onSubmit={(t) => useStore.getState().setActive(addCommonParent(t))}
          />
        )}
      </div>

      <div className="hier-foot">
        <button className="link danger" onClick={() => confirm('Delete everything and start over?') && reset()}>Reset workspace</button>
      </div>
    </aside>
  );
}

function TreeItem({ canvas, depth }: { canvas: Canvas; depth: number }) {
  const s = useStore();
  const kids = childrenOf(s.canvases, canvas.id);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const active = s.activeId === canvas.id;

  const deleteBranch = () => {
    const n = branchIds(s.canvases, canvas.id).length;
    if (confirm(`Delete “${canvas.topic}”${n > 1 ? ` and its ${n - 1} sub-canvas(es)` : ''}?`)) s.deleteBranch(canvas.id);
  };

  return (
    <li>
      <div className={`tree-row ${active ? 'active' : ''}`} style={{ paddingLeft: 8 + depth * 14 }}>
        <button className="tree-name" onClick={() => s.setActive(canvas.id)} title={canvas.topic}>
          {kids.length ? '▾' : '•'} {canvas.topic}
          <span className="muted small"> {canvas.nodes.length}</span>
        </button>
        <span className="tree-actions">
          {canvas.topicBusy && <span className="spinner small" />}
          <button className="icon" title="Add a sub-canvas with your own topic" onClick={() => setAdding((a) => !a)}>＋</button>
          <button
            className="icon"
            title="Let the model propose a sub-canvas topic"
            disabled={canvas.topicBusy}
            onClick={() => { setErr(null); generateChildCanvas(canvas.id).catch((e) => setErr(e.message)); }}
          >✨</button>
          <button className="icon danger" title="Delete this canvas and its sub-canvases" onClick={deleteBranch}>🗑</button>
        </span>
      </div>
      {err && <div className="error small" style={{ marginLeft: 8 + depth * 14 }}>{err}</div>}
      {adding && (
        <div style={{ paddingLeft: 22 + depth * 14 }}>
          <TopicForm placeholder="Subtopic…" autoFocus onSubmit={(t) => { addChildCanvas(canvas.id, t); setAdding(false); }} />
        </div>
      )}
      {kids.length > 0 && <ul className="tree">{kids.map((k) => <TreeItem key={k.id} canvas={k} depth={depth + 1} />)}</ul>}
    </li>
  );
}

function TopicForm({ label, placeholder, onSubmit, autoFocus }: { label?: string; placeholder: string; onSubmit: (t: string) => void; autoFocus?: boolean }) {
  const [v, setV] = useState('');
  return (
    <form className="topic-form" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onSubmit(v.trim()); setV(''); } }}>
      {label && <label>{label}</label>}
      <div className="row">
        <input value={v} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => setV(e.target.value)} />
        <button type="submit" disabled={!v.trim()}>Add</button>
      </div>
    </form>
  );
}
