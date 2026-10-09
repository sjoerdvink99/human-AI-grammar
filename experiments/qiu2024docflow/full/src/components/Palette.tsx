// process 1 [human compose]: components are dragged from here onto the canvas.
import { DESCRIPTIONS, LABELS, type ComponentType } from '../types';

const ORDER: ComponentType[] = ['corpus', 'encoder', 'explorer', 'categorizer', 'mapper', 'flow'];

export function Palette({ onAdd }: { onAdd: (t: ComponentType) => void }) {
  return (
    <aside className="palette">
      <h4>Components</h4>
      {ORDER.map((t) => (
        <div
          key={t}
          className={`palette-item pi-${t}`}
          draggable
          onDragStart={(e) => { e.dataTransfer.setData('application/x-component', t); e.dataTransfer.effectAllowed = 'move'; }}
          onDoubleClick={() => onAdd(t)}
          title="Drag onto the canvas (or double-click)"
        >
          <b>{LABELS[t]}</b>
          <span>{DESCRIPTIONS[t]}</span>
        </div>
      ))}
      <div className="help">
        <h4>How to</h4>
        <ol>
          <li>Corpus → Encoder → Explorer</li>
          <li>Ask a question ending in <b>?</b> for semantic retrieval; plain text does a keyword search.</li>
          <li>Explorer → Categorizer to group documents by their answers.</li>
          <li>Tick categories and connect another Explorer + Categorizer to refine.</li>
          <li>Flow Explorer shows how documents move between categorizers.</li>
        </ol>
        <button className="link" onClick={() => onAdd('__starter' as ComponentType)}>Add a starter pipeline</button>
      </div>
    </aside>
  );
}
