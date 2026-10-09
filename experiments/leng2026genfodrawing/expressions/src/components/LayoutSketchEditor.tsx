// [human modify] layout + [human generate] sketch on one surface. Reused by P4 (revise before regenerating).
import { useState } from 'react';
import { emptySketch, useStore } from '../store';
import { strokesToPng } from '../tools/raster';
import type { Stroke } from '../types';
import { Segmented } from './common';
import { Surface, type SurfaceMode } from './Surface';

export function LayoutSketchEditor({ size = 512 }: { size?: number }) {
  const { foundObject, layout, layoutInitial, sketch, set } = useStore();
  const [mode, setMode] = useState<SurfaceMode>('layout');
  const [width, setWidth] = useState(3);
  const setStrokes = (strokes: Stroke[]) => set({ sketch: { strokes, dataUrl: strokesToPng(strokes) } });

  return (
    <div className="editor">
      <div className="toolbar">
        <Segmented value={mode === 'layout' ? 'move boxes' : 'sketch'} options={['move boxes', 'sketch'] as const} onChange={(v) => setMode(v === 'sketch' ? 'sketch' : 'layout')} />
        {mode === 'sketch' && (
          <>
            <label className="inline-field">pen <input type="range" min={1} max={10} value={width} onChange={(e) => setWidth(+e.target.value)} /></label>
            <button onClick={() => setStrokes(sketch.strokes.slice(0, -1))} disabled={!sketch.strokes.length}>Undo</button>
            <button onClick={() => set({ sketch: emptySketch() })} disabled={!sketch.strokes.length}>Clear sketch</button>
          </>
        )}
        {mode === 'layout' && layoutInitial && (
          <button onClick={() => set({ layout: layoutInitial.map((b) => ({ ...b })) })}>Reset to suggested layout</button>
        )}
      </div>
      <Surface
        mode={mode}
        size={size}
        foundObject={foundObject}
        layout={layout}
        onLayout={(l) => set({ layout: l })}
        strokes={sketch.strokes}
        onStrokes={setStrokes}
        pen={{ width, color: '#1d3557' }}
      />
      <p className="hint">{mode === 'layout' ? 'Drag boxes to move them; drag the corner square to resize. ★ is your found object.' : 'Sketch roughly how the elements should look and connect to the object.'}</p>
    </div>
  );
}
