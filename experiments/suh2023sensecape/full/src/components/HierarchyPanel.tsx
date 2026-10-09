/**
 * Hierarchy view (hierarchy_N): an outline of canvases. Selecting an item opens
 * that canvas and makes it the target of the hierarchy actions (processes 16–20, 22).
 */
import { useState } from 'react';
import { useStore } from '../store';
import { children, roots, type Canvases } from '../hierarchy';
import { createGeneratedSubtopic } from '../actions';
import { Spinner } from './common';
import type { Canvas } from '../types';

type Mode = null | 'custom' | 'broad' | 'independent' | 'connect';

export function HierarchyPanel() {
  const canvases = useStore((s) => s.canvases);
  const activeId = useStore((s) => s.activeCanvasId);
  const { setActive, createChildCanvas, createBroadTopic, createIndependent, connectHierarchies, deleteBranch } =
    useStore();
  const [mode, setMode] = useState<Mode>(null);
  const [topic, setTopic] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState('');
  const active = canvases[activeId];
  const rootList = roots(canvases);

  const open = (m: Mode) => {
    setMode(m);
    setTopic('');
    setPicked(rootList.map((r) => r.id));
  };

  const submit = () => {
    const t = topic.trim();
    if (!t) return;
    let id = '';
    if (mode === 'custom') id = createChildCanvas(activeId, t, true); // 16
    if (mode === 'broad') id = createBroadTopic(activeId, t); // 18
    if (mode === 'independent') id = createIndependent(t); // 19
    if (mode === 'connect') {
      if (picked.length < 2) return;
      id = connectHierarchies(picked, t); // 20
    }
    if (id) setActive(id);
    setMode(null);
  };

  const generated = async () => {
    // 17
    setGenBusy(true);
    setGenError('');
    try {
      setActive(await createGeneratedSubtopic(activeId));
    } catch (e) {
      setGenError((e as Error).message);
    } finally {
      setGenBusy(false);
    }
  };

  const prune = () => {
    // 22
    const count = countBranch(canvases, activeId);
    if (confirm(`Delete "${active.topic}"${count > 1 ? ` and its ${count - 1} sub-canvas(es)` : ''}?`)) deleteBranch(activeId);
  };

  const placeholder: Record<Exclude<Mode, null>, string> = {
    custom: `Subtopic of "${active?.topic}"`,
    broad: 'Broader topic above this hierarchy',
    independent: 'Topic for a new hierarchy',
    connect: 'Common higher-level topic',
  };

  return (
    <aside className="hierarchy">
      <h2>Topic hierarchy</h2>
      <div className="tree">
        {rootList.map((r) => (
          <TreeItem key={r.id} canvas={r} canvases={canvases} activeId={activeId} onSelect={setActive} depth={0} />
        ))}
      </div>

      <div className="h-actions">
        <div className="h-target">
          Selected: <b>{active?.topic}</b>
        </div>
        <button onClick={() => open('custom')}>+ Custom subtopic</button>
        <button onClick={generated} disabled={genBusy}>
          {genBusy ? <Spinner label="Generating…" /> : '+ Generated subtopic'}
        </button>
        {genError && <div className="error-text">{genError}</div>}
        <button onClick={() => open('broad')}>↑ Broad topic</button>
        <button onClick={() => open('independent')}>+ New hierarchy</button>
        <button onClick={() => open('connect')} disabled={rootList.length < 2} title="Connect independent hierarchies under a common topic">
          ⇄ Connect hierarchies
        </button>
        <button className="danger" onClick={prune}>
          🗑 Delete branch
        </button>
      </div>

      {mode && (
        <form
          className="h-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {mode === 'connect' && (
            <div className="pick-roots">
              {rootList.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    checked={picked.includes(r.id)}
                    onChange={(e) =>
                      setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))
                    }
                  />
                  {r.topic}
                </label>
              ))}
            </div>
          )}
          <input autoFocus placeholder={placeholder[mode]} value={topic} onChange={(e) => setTopic(e.target.value)} />
          <div className="row">
            <button type="submit" disabled={!topic.trim() || (mode === 'connect' && picked.length < 2)}>
              Create
            </button>
            <button type="button" onClick={() => setMode(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </aside>
  );
}

function countBranch(c: Canvases, id: string): number {
  return 1 + children(c, id).reduce((a, ch) => a + countBranch(c, ch.id), 0);
}

function TreeItem({
  canvas,
  canvases,
  activeId,
  onSelect,
  depth,
}: {
  canvas: Canvas;
  canvases: Canvases;
  activeId: string;
  onSelect: (id: string) => void;
  depth: number;
}) {
  const kids = children(canvases, canvas.id);
  const nodeCount = canvas.nodes.filter((n) => n.type !== 'group').length;
  return (
    <div className="tree-item">
      <button
        className={`tree-label ${canvas.id === activeId ? 'active' : ''}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => onSelect(canvas.id)}
        title={canvas.topic}
      >
        <span className="tree-glyph">{kids.length ? '▾' : '•'}</span>
        <span className="tree-topic">{canvas.topic}</span>
        {canvas.topicStatus === 'loading' ? <span className="spinner small" /> : <span className="count">{nodeCount}</span>}
      </button>
      {kids.map((k) => (
        <TreeItem key={k.id} canvas={k} canvases={canvases} activeId={activeId} onSelect={onSelect} depth={depth + 1} />
      ))}
    </div>
  );
}
