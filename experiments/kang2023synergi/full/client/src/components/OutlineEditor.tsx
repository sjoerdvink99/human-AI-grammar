/**
 * tool_6 outline editor.
 * Process 4: [human compose] dropped threads / context cards -> outline_2.
 * Process 5: [human modify] edit labels, nest, rearrange, merge, remove -> outline_3 (loop).
 */
import { useState } from 'react';
import type { DragPayload, OutlineNode } from '../types';
import { ContextCard } from './ThreadsPanel';
import { type DropPos, insertAt, merge, move, remove, uid, update } from '../lib/outline';

interface Props {
  outline: OutlineNode;
  onChange: (o: OutlineNode) => void;
  resolvePayload: (p: DragPayload) => OutlineNode[];
}

function readDrag(e: React.DragEvent): DragPayload | null {
  try {
    return JSON.parse(e.dataTransfer.getData('application/x-systemx'));
  } catch {
    return null;
  }
}

export function OutlineEditor({ outline, onChange, resolvePayload }: Props) {
  const [checked, setChecked] = useState<string[]>([]);
  const [hover, setHover] = useState<{ id: string; pos: DropPos } | null>(null);

  function drop(e: React.DragEvent, targetId: string, pos: DropPos) {
    e.preventDefault();
    e.stopPropagation();
    setHover(null);
    const p = readDrag(e);
    if (!p) return;
    if (p.type === 'outline') onChange(move(outline, p.nodeId, targetId, pos));
    else onChange(insertAt(outline, targetId, pos, resolvePayload(p)));
  }

  function dragOver(e: React.DragEvent, n: OutlineNode) {
    e.preventDefault();
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const pos: DropPos = n.kind === 'thread' && y > 0.3 && y < 0.7 ? 'inside' : y < 0.5 ? 'before' : 'after';
    if (hover?.id !== n.id || hover.pos !== pos) setHover({ id: n.id, pos });
  }

  const toggle = (id: string) => setChecked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  // Render function (not a component) so nodes aren't remounted mid-drag.
  function renderNode(n: OutlineNode): React.ReactNode {
    const cls = hover?.id === n.id ? `drop-${hover.pos}` : '';
    if (n.kind === 'context')
      return (
        <li
          key={n.id}
          className={`outline-context ${cls}`}
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData('application/x-systemx', JSON.stringify({ type: 'outline', nodeId: n.id }));
          }}
          onDragOver={(e) => dragOver(e, n)}
          onDragLeave={() => setHover(null)}
          onDrop={(e) => drop(e, n.id, hover?.pos === 'after' ? 'after' : 'before')}
        >
          <ContextCard c={n.context!} compact />
          <button className="icon" title="Remove citing sentence" onClick={() => onChange(remove(outline, n.id).root)}>
            ×
          </button>
        </li>
      );
    return (
      <li key={n.id} className="outline-thread">
        <div
          className={`outline-row ${cls}`}
          draggable
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData('application/x-systemx', JSON.stringify({ type: 'outline', nodeId: n.id }));
          }}
          onDragOver={(e) => dragOver(e, n)}
          onDragLeave={() => setHover(null)}
          onDrop={(e) => drop(e, n.id, hover?.pos || 'inside')}
        >
          <input type="checkbox" checked={checked.includes(n.id)} onChange={() => toggle(n.id)} title="Select to merge" />
          <span className="grip" title="Drag to rearrange">⋮⋮</span>
          <LabelInput
            value={n.label || ''}
            onCommit={(label) => label !== n.label && onChange(update(outline, n.id, { label }))}
          />
          <button
            className="icon"
            title="Add nested thread"
            onClick={() => onChange(insertAt(outline, n.id, 'inside', [{ id: uid('t'), kind: 'thread', label: 'New thread', children: [] }]))}
          >
            ↳+
          </button>
          <button className="icon" title="Remove thread" onClick={() => onChange(remove(outline, n.id).root)}>
            ×
          </button>
        </div>
        {n.children.length > 0 && (
          <ul>
            {n.children.map((c) => (
              renderNode(c)
            ))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <div className="outline">
      <div className="sub-head">
        <h3>Outline</h3>
        <div>
          <button
            className="secondary"
            onClick={() => onChange(insertAt(outline, outline.id, 'inside', [{ id: uid('t'), kind: 'thread', label: 'New thread', children: [] }]))}
          >
            + Thread
          </button>
          <button
            className="secondary"
            disabled={checked.length < 2}
            onClick={() => {
              onChange(merge(outline, checked));
              setChecked([]);
            }}
            title="Merge the checked threads into the first one checked"
          >
            Merge ({checked.length})
          </button>
        </div>
      </div>
      <div
        className={`outline-drop ${hover?.id === outline.id ? 'drop-inside' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (hover?.id !== outline.id) setHover({ id: outline.id, pos: 'inside' });
        }}
        onDragLeave={() => setHover(null)}
        onDrop={(e) => drop(e, outline.id, 'inside')}
      >
        {outline.children.length === 0 && <p className="hint">Drag research threads or citing-sentence cards here to build your outline.</p>}
        <ul className="outline-tree">
          {outline.children.map((c) => (
            renderNode(c)
          ))}
        </ul>
      </div>
    </div>
  );
}

function LabelInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setV(value);
  }
  return (
    <textarea
      className="label-input"
      rows={1}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onCommit(v.trim() || 'Untitled thread')}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
      onDragStart={(e) => e.preventDefault()}
      draggable={false}
    />
  );
}
