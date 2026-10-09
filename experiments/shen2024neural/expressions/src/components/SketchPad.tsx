// P1: (scene_1) -> [human generate] -> (scene_2)+(sketch_1) -> [human select] -> +(stroke_1)+(target_canvas_1) -> [tool translate] -> (scene_3)+(sketch_2)
import { useState } from 'react';
import { placeSelectedStrokes } from '../ops';
import { currentScene, setState, uid, useStore } from '../state/store';
import { DrawLayer } from './DrawLayer';
import { run, Tag } from './ui';

const COLORS = ['#1d1f24', '#d0453a', '#2f6fed', '#2e9c5a', '#c98a1b', '#8a4fd1'];

export function SketchPad() {
  const sketch = useStore((s) => s.sketch);
  const selection = useStore((s) => s.strokeSelection);
  const selectedCanvasId = useStore((s) => s.selectedCanvasId);
  const canvases = useStore((s) => currentScene(s).canvases);
  const [mode, setMode] = useState<'draw' | 'select'>('draw');
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(6);
  const [hidePlaced, setHidePlaced] = useState(false);

  const visible = sketch.filter((s) => !(hidePlaced && s.placedOn));
  const unplaced = sketch.filter((s) => !s.placedOn);

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Sketch pad</h2>
        <span className="muted">P1</span>
      </header>
      <div className="toolbar">
        <div className="seg">
          <button className={mode === 'draw' ? 'on' : ''} onClick={() => setMode('draw')} title="[human generate] sketch_1">✎ Draw</button>
          <button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')} title="[human select] stroke_1 (shift-click adds)">◎ Select</button>
        </div>
        <div className="swatches">
          {COLORS.map((c) => (
            <button key={c} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
          ))}
        </div>
        <input type="range" min={2} max={24} value={width} onChange={(e) => setWidth(Number(e.target.value))} title="stroke width" />
      </div>
      <div className="pad-wrap">
        <DrawLayer
          className="pad"
          strokes={visible.map((s) => ({ ...s, dim: !!s.placedOn }))}
          mode={mode}
          color={color}
          width={width}
          selection={selection}
          background="#ffffff"
          onStroke={(points) => setState((s) => ({ sketch: [...s.sketch, { id: uid('s'), points, color, width }] }))}
          onToggleSelect={(id, additive) => setState((s) => {
            if (!id) return { strokeSelection: additive ? s.strokeSelection : [] };
            const has = s.strokeSelection.includes(id);
            if (additive) return { strokeSelection: has ? s.strokeSelection.filter((x) => x !== id) : [...s.strokeSelection, id] };
            return { strokeSelection: has && s.strokeSelection.length === 1 ? [] : [id] };
          })}
        />
      </div>
      <div className="row small">
        <button onClick={() => setState(() => ({ strokeSelection: unplaced.map((s) => s.id) }))} disabled={!unplaced.length}>Select unplaced</button>
        <button onClick={() => setState((s) => ({ sketch: s.sketch.slice(0, -1) }))} disabled={!sketch.length}>Undo stroke</button>
        <button onClick={() => setState((s) => ({ sketch: s.sketch.filter((k) => !s.strokeSelection.includes(k.id)), strokeSelection: [] }))} disabled={!selection.length}>Delete</button>
        <button onClick={() => setState(() => ({ sketch: [], strokeSelection: [] }))} disabled={!sketch.length}>Clear</button>
        <label className="check"><input type="checkbox" checked={hidePlaced} onChange={(e) => setHidePlaced(e.target.checked)} />hide placed</label>
      </div>
      <div className="place">
        <label>
          Target canvas <Tag>target_canvas</Tag>
          <select value={selectedCanvasId ?? ''} onChange={(e) => setState(() => ({ selectedCanvasId: e.target.value || null }))}>
            <option value="">— choose (or click one in 3D) —</option>
            {canvases.map((c) => <option key={c.id} value={c.id}>{c.name}{c.overlay ? ' (overlay)' : ''}</option>)}
          </select>
        </label>
        <button className="primary" disabled={!selection.length || !selectedCanvasId} onClick={() => run(placeSelectedStrokes)} title="[tool translate] -> scene_3 + sketch_2">
          Place {selection.length || ''} stroke{selection.length === 1 ? '' : 's'} on canvas →
        </button>
        {!canvases.length && <p className="hint">Add a canvas in the 3D view first, then draw here, select strokes and place them.</p>}
      </div>
    </section>
  );
}
