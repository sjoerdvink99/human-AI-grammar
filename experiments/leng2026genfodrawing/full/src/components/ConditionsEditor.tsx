// Shared editor for the generation conditions: layout (human modify), sketch strokes
// (human generate / redraw), and Process 5 contour → sketch guidance.
import { useState } from 'react';
import { useStore } from '../state.ts';
import { SketchEditor, type EditorMode } from './SketchEditor.tsx';
import { contourToStrokes, extractContour } from '../lib/contour.ts';
import type { Layout } from '../types.ts';

export function ConditionsEditor({ compact }: { compact?: boolean }) {
  const { s, patch } = useStore();
  const [mode, setMode] = useState<EditorMode>('move');
  const [pen, setPen] = useState(3);
  const [undo, setUndo] = useState<typeof s.strokes[]>([]);
  if (!s.layout || !s.found_object) return null;

  const setStrokes = (strokes: typeof s.strokes) => {
    setUndo([...undo.slice(-30), s.strokes]);
    patch({ strokes });
  };
  const setLayout = (layout: Layout) => {
    const obj = layout.find((b) => b.kind === 'object');
    patch({ layout, ...(obj ? { object_box: obj } : {}) });
  };

  // Process 5: [tool_2 extract] object_contour
  const extract = () => {
    if (!s.object_mask_crop) return;
    const object_contour = extractContour(s.object_mask_crop);
    patch({ object_contour, contour_region: object_contour.map(() => true) });
    setMode('contour');
  };
  // Process 5: [tool_2 translate] contour_region → contour_sketch (merged into sketch strokes)
  const applyContour = () => {
    if (!s.object_contour || !s.contour_region) return;
    const objBox = s.layout!.find((b) => b.kind === 'object')!;
    const contour_sketch = contourToStrokes(s.object_contour, s.contour_region, objBox, pen);
    setStrokes([...s.strokes.filter((x) => x.source !== 'contour'), ...contour_sketch]);
    setMode('pen');
  };

  return (
    <div className={`conditions ${compact ? 'compact' : ''}`}>
      <div className="toolbar">
        {(['move', 'pen', 'erase'] as const).map((m) => (
          <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
            {m === 'move' ? '✥ Boxes' : m === 'pen' ? '✎ Pen' : '⌫ Eraser'}
          </button>
        ))}
        <button className={mode === 'contour' ? 'on' : ''} onClick={s.object_contour ? () => setMode('contour') : extract} title="use the object's outline as sketch guidance">
          ◌ Object outline
        </button>
        <label className="small">
          width <input type="range" min={1} max={10} value={pen} onChange={(e) => setPen(Number(e.target.value))} />
        </label>
        <button disabled={!undo.length} onClick={() => (patch({ strokes: undo[undo.length - 1] }), setUndo(undo.slice(0, -1)))}>
          Undo
        </button>
        <button disabled={!s.strokes.length} onClick={() => setStrokes([])}>
          Clear strokes
        </button>
        {s.layout_suggested && (
          <button onClick={() => setLayout(s.layout_suggested!.map((b) => ({ ...b })))} title="back to the model's layout">
            Reset layout
          </button>
        )}
      </div>
      {mode === 'contour' && s.contour_region && (
        <div className="toolbar contour">
          <span className="small">Brush over the outline to keep or drop parts ({s.contour_region.filter(Boolean).length}/{s.contour_region.length} points)</span>
          <button onClick={() => patch({ contour_region: s.contour_region!.map(() => true) })}>All</button>
          <button onClick={() => patch({ contour_region: s.contour_region!.map(() => false) })}>None</button>
          <button className="primary" onClick={applyContour} disabled={!s.contour_region.some(Boolean)}>
            Use as sketch
          </button>
        </div>
      )}
      <SketchEditor
        found_object={s.found_object}
        layout={s.layout}
        onLayoutChange={setLayout}
        strokes={s.strokes}
        onStrokesChange={setStrokes}
        mode={mode}
        penWidth={pen}
        lockAspect={s.found_object_aspect}
        object_contour={s.object_contour}
        contour_region={s.contour_region}
        onRegionChange={(contour_region) => patch({ contour_region })}
      />
    </div>
  );
}
