import { useEffect, useState } from 'react';
import { useReactFlow, useStore as useFlowStore } from '@xyflow/react';
import { nameCanvas } from '../actions';
import { useStore } from '../store';
import { ancestors, levelForZoom, NODE_W } from '../tools';
import type { LevelMode } from '../types';
import { useCopySelection } from './CanvasView';

const MODES: { id: LevelMode; label: string }[] = [
  { id: 'auto', label: 'Auto (zoom)' },
  { id: 'full', label: 'Full' },
  { id: 'lines', label: 'Lines' },
  { id: 'summary', label: 'Summary' },
  { id: 'keywords', label: 'Keywords' },
];

export function Toolbar() {
  const s = useStore();
  const canvas = s.canvases[s.activeId];
  const zoom = useFlowStore((f) => f.transform[2]);
  const { screenToFlowPosition } = useReactFlow();
  const copy = useCopySelection();
  const [title, setTitle] = useState(canvas.topic);
  useEffect(() => setTitle(canvas.topic), [canvas.topic, canvas.id]);
  const path = ancestors(s.canvases, canvas.id);
  const selectedCount = canvas.nodes.filter((n) => n.selected).length;

  const addCenterNode = () => {
    const p = screenToFlowPosition({ x: window.innerWidth / 2 + 130, y: window.innerHeight / 2 });
    s.addNode(canvas.id, { x: p.x - NODE_W / 2, y: p.y - 40 }, { text: '' }, true);
  };

  return (
    <header className="toolbar">
      <nav className="crumbs">
        {path.slice(0, -1).map((c) => (
          <span key={c.id}>
            <button className="link" onClick={() => s.setActive(c.id)}>{c.topic}</button> ›{' '}
          </span>
        ))}
        <input
          className="title-input"
          value={title}
          title="Canvas topic — edit to name it yourself"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== canvas.topic && s.patchCanvas(canvas.id, { topic: title.trim(), topicSource: 'user' })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <button className="icon" disabled={canvas.topicBusy} title="Let the model name this canvas from its contents" onClick={() => nameCanvas(canvas.id, true)}>
          {canvas.topicBusy ? <span className="spinner small" /> : '✨'}
        </button>
        {canvas.topicSource === 'model' && <span className="muted small">auto-named</span>}
      </nav>

      <div className="group">
        <button onClick={addCenterNode} title="Add a node (or double-click the canvas)">＋ Node</button>
        <button disabled={!selectedCount} onClick={copy} title="Copy selected nodes (⌘/Ctrl+C)">⧉ Copy{selectedCount ? ` (${selectedCount})` : ''}</button>
        <button
          disabled={!s.clipboard}
          title="Paste copied nodes in the middle of the view (⌘/Ctrl+V pastes at the mouse; right-click the canvas to paste there)"
          onClick={() => s.paste(canvas.id, screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }))}
        >
          📋 Paste{s.clipboard ? ` (${s.clipboard.nodes.length})` : ''}
        </button>
      </div>

      <div className="group levels" title="Semantic zoom: what level of detail responses show">
        <span className="muted small">Detail:</span>
        {MODES.map((m) => (
          <button key={m.id} className={s.levelMode === m.id ? 'on' : ''} onClick={() => s.setLevelMode(m.id)}>
            {m.label}
          </button>
        ))}
        <span className="muted small zoom">{Math.round(zoom * 100)}%{s.levelMode === 'auto' ? ` → ${levelForZoom(zoom)}` : ''}</span>
      </div>
    </header>
  );
}
