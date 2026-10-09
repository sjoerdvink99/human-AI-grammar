import { useRef } from 'react';
import { useStore } from '../store.ts';
import type { Tool } from '../types.ts';
import { importImageFiles } from '../importer.ts';
import { notify } from '../notify.ts';

const GROUPS: { title: string; tools: { id: Tool; icon: string; label: string; key?: string; tip: string }[] }[] = [
  {
    title: 'Compose',
    tools: [
      { id: 'select', icon: '↖', label: 'Select', key: 'v', tip: 'Select, move, resize. Hover an item to see its provenance.' },
      { id: 'draw', icon: '✎', label: 'Draw', key: 'p', tip: 'Freehand sketch on the canvas.' },
      { id: 'text', icon: 'T', label: 'Text', key: 't', tip: 'Add a text note.' },
      { id: 'tag', icon: '#', label: 'Local tag', key: 'g', tip: 'Place a text tag that influences nearby generations.' },
    ],
  },
  {
    title: 'Path strokes',
    tools: [
      { id: 'semantic', icon: '〰', label: 'Semantic', key: '1', tip: 'Draw a path among tags: sketches blending nearby concepts.' },
      { id: 'transform', icon: '⤳', label: 'Transform', key: '2', tip: 'Select a source, then draw a path: the source transformed by nearby tags.' },
      { id: 'variation', icon: '≋', label: 'Variation', key: '3', tip: 'Select a design, then draw a path: near = subtle, far = divergent.' },
      { id: 'style', icon: '🎨', label: 'Style', key: '4', tip: 'Select a style reference, then draw a path: near = high fidelity, far = low.' },
    ],
  },
  {
    title: 'Generate',
    tools: [
      { id: 'stamp', icon: '◉', label: 'Stamp', key: 's', tip: 'Click to stamp an image from global + nearby local tags.' },
      { id: 'lens', icon: '🔍', label: 'Lens', key: 'l', tip: 'Drag a lens over content to remix it in place.' },
      { id: 'crop', icon: '✂', label: 'Crop part', key: 'c', tip: 'Drag over sketches to cut parts for recomposition.' },
    ],
  },
];

export const TOOL_KEYS: Record<string, Tool> = Object.fromEntries(
  GROUPS.flatMap((g) => g.tools.filter((t) => t.key).map((t) => [t.key!, t.id])),
);

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const drawColor = useStore((s) => s.drawColor);
  const drawWidth = useStore((s) => s.drawWidth);
  const set = useStore((s) => s.set);
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <nav className="toolbar">
      {GROUPS.map((g) => (
        <div key={g.title} className="tool-group">
          <div className="group-title">{g.title}</div>
          {g.tools.map((t) => (
            <button
              key={t.id}
              className={tool === t.id ? 'tool active' : 'tool'}
              title={`${t.label}${t.key ? ` (${t.key.toUpperCase()})` : ''} — ${t.tip}`}
              onClick={() => setTool(t.id)}
            >
              <span className="icon">{t.icon}</span>
              <span className="tool-label">{t.label}</span>
            </button>
          ))}
          {g.title === 'Compose' && (
            <button className="tool" title="Import images (or drop files on the canvas)" onClick={() => fileRef.current?.click()}>
              <span className="icon">🖼</span>
              <span className="tool-label">Import</span>
            </button>
          )}
        </div>
      ))}
      {tool === 'draw' && (
        <div className="tool-group">
          <div className="group-title">Pen</div>
          <input type="color" value={drawColor} onChange={(e) => set('drawColor', e.target.value)} title="Colour" />
          <input type="range" min={1} max={16} value={drawWidth} onChange={(e) => set('drawWidth', +e.target.value)} title="Width" />
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          const v = useStore.getState().view;
          if (files.length) importImageFiles(files, { x: v.x + 200 / v.zoom, y: v.y + 150 / v.zoom }).catch((err) => notify(err.message));
          e.target.value = '';
        }}
      />
    </nav>
  );
}
