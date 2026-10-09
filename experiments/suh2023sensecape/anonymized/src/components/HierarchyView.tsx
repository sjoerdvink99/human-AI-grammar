import { useState } from 'react';
import { useStore } from '../store';
import type { HNode } from '../types';

/** r33 — the hierarchy of canvases shown as an outline, with P16–P20 and P22 controls. */
export function HierarchyView() {
  const hierarchy = useStore((s) => s.hierarchy);
  const canvases = useStore((s) => s.canvases);
  const activeId = useStore((s) => s.activeId);
  const sel = useStore((s) => s.hierarchySelection);
  const lastTop = useStore((s) => s.lastTopLevelId);
  const broaderStatus = useStore((s) => s.broaderStatus);
  const st = useStore.getState;
  const [childTopic, setChildTopic] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [underTopic, setUnderTopic] = useState('');

  const children = (pid: string | null) => hierarchy.filter((h) => h.parentId === pid);

  const renderNode = (h: HNode, depth: number): JSX.Element => {
    const c = canvases[h.id];
    const kids = children(h.id);
    return (
      <li key={h.id}>
        <div
          className={`hrow ${sel === h.id ? 'sel' : ''} ${activeId === h.id ? 'active' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => st().selectHierarchy(sel === h.id ? null : h.id)}
          onDoubleClick={() => st().setActive(h.id)}
          title="Click to select · double-click to open"
        >
          <span className="hdot">{kids.length ? '▾' : '•'}</span>
          <span className="htitle">{c?.title ?? '(missing)'}</span>
          <span className="hcount">{c?.nodes.length ?? 0}</span>
          {activeId !== h.id && (
            <button
              className="link small"
              onClick={(e) => {
                e.stopPropagation();
                st().setActive(h.id);
              }}
            >
              open
            </button>
          )}
        </div>
        {kids.length > 0 && <ul>{kids.map((k) => renderNode(k, depth + 1))}</ul>}
      </li>
    );
  };

  const selCanvas = sel ? canvases[sel] : undefined;

  return (
    <aside className="sidebar">
      <h2>Canvases</h2>
      <ul className="tree">{children(null).map((h) => renderNode(h, 0))}</ul>

      {selCanvas && (
        <div className="panel">
          <div className="panel-title">Selected: “{selCanvas.title}”</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              st().addChildCanvas(sel!, childTopic); // P16
              setChildTopic('');
            }}
          >
            <input value={childTopic} onChange={(e) => setChildTopic(e.target.value)} placeholder="Subtopic name" />
            <button disabled={!childTopic.trim()}>Add sub-canvas</button>
          </form>
          <button onClick={() => st().suggestBroader(sel!)} disabled={broaderStatus === 'pending'}>
            {broaderStatus === 'pending' ? 'Thinking…' : '✨ Suggest broader topic'}
          </button>
          {broaderStatus === 'error' && <div className="error small">Could not suggest a topic. Try again.</div>}
          <button
            className="danger"
            disabled={hierarchy.length <= 1}
            onClick={() => {
              const n = 1 + hierarchy.filter((h) => isDesc(hierarchy, h.id, sel!)).length;
              if (confirm(`Delete “${selCanvas.title}”${n > 1 ? ` and ${n - 1} sub-canvas(es)` : ''}?`)) st().deleteCanvas(sel!); // P22
            }}
          >
            Delete canvas
          </button>
        </div>
      )}

      <div className="panel">
        <div className="panel-title">New canvas</div>
        <input value={newTopic} onChange={(e) => setNewTopic(e.target.value)} placeholder="Topic" />
        <div className="row">
          <button
            disabled={!newTopic.trim()}
            onClick={() => {
              st().addRootCanvas(newTopic); // P18
              setNewTopic('');
            }}
          >
            New root
          </button>
          <button
            disabled={!newTopic.trim()}
            title="Creates a canvas that becomes the parent of all current top-level canvases"
            onClick={() => {
              st().addTopLevel(newTopic); // P19
              setNewTopic('');
            }}
          >
            New top level
          </button>
        </div>
        {lastTop && canvases[lastTop] && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              st().addUnderTopLevel(underTopic); // P20
              setUnderTopic('');
            }}
          >
            <input
              value={underTopic}
              onChange={(e) => setUnderTopic(e.target.value)}
              placeholder={`Add under “${canvases[lastTop].title}”`}
            />
            <button disabled={!underTopic.trim()}>Add</button>
          </form>
        )}
      </div>
      <button
        className="link small reset"
        onClick={() => confirm('Erase all canvases?') && st().reset()}
      >
        Reset workspace
      </button>
    </aside>
  );
}

function isDesc(h: HNode[], id: string, ancestor: string): boolean {
  let cur = h.find((x) => x.id === id)?.parentId;
  while (cur) {
    if (cur === ancestor) return true;
    cur = h.find((x) => x.id === cur)?.parentId;
  }
  return false;
}
