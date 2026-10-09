// P1: (drawing_reference) → [human generate] drawing
import { useState } from 'react';
import { Segmented } from '../components/common';
import { Surface } from '../components/Surface';
import { emptySketch, useStore } from '../store';
import { flattenDrawing } from '../tools/raster';
import type { Stroke } from '../types';

const COLORS = ['#222222', '#555555', '#c0392b', '#2471a3', '#1e8449', '#d4ac0d'];

function download(dataUrl: string, name: string) {
  const a = document.createElement('a');
  a.href = dataUrl; a.download = name; a.click();
}

export function DrawStage() {
  const { drawingReference, pencilSketch, drawing, foundObject, set } = useStore();
  const [opacity, setOpacity] = useState(0.5);
  const [width, setWidth] = useState(3);
  const [color, setColor] = useState(COLORS[0]);
  const [view, setView] = useState<'reference' | 'pencil only'>('reference');
  if (!drawingReference) return null;
  const setStrokes = (strokes: Stroke[]) => set({ drawing: { strokes, dataUrl: '' } });

  return (
    <section className="stage">
      <header>
        <h2>Draw</h2>
        <p className="hint">Trace and improvise over the reference. Then draw it for real around your {foundObject?.label}.</p>
      </header>
      <div className="row top">
        <div className="editor">
          <div className="toolbar">
            <label className="inline-field">reference <input type="range" min={0} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(+e.target.value)} /></label>
            <label className="inline-field">pen <input type="range" min={1} max={12} value={width} onChange={(e) => setWidth(+e.target.value)} /></label>
            <div className="swatches">{COLORS.map((c) => <button key={c} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}</div>
            <button onClick={() => setStrokes(drawing.strokes.slice(0, -1))} disabled={!drawing.strokes.length}>Undo</button>
            <button onClick={() => set({ drawing: emptySketch() })} disabled={!drawing.strokes.length}>Clear</button>
          </div>
          <Surface mode="sketch" strokes={drawing.strokes} onStrokes={setStrokes} underlay={view === 'reference' ? drawingReference : pencilSketch?.dataUrl} underlayOpacity={opacity} showBoxes={false} pen={{ width, color }} />
        </div>
        <aside className="panel side">
          <h3>Drawing reference</h3>
          <Segmented value={view} options={['reference', 'pencil only'] as const} onChange={setView} />
          <img className="thumb" src={drawingReference} alt="drawing reference" />
          <button onClick={() => download(drawingReference, 'drawing-reference.png')}>Download reference</button>
          <button className="primary" onClick={async () => download(await flattenDrawing(drawing.strokes, drawingReference), 'drawing.png')}>Download my drawing</button>
          <button onClick={async () => download(await flattenDrawing(drawing.strokes), 'drawing-lines.png')}>Download lines only</button>
        </aside>
      </div>
    </section>
  );
}
