/** Pen toolbar and per-pen options (colors_1 palette, color_1 choice, texture_1 settings, basic pen). */
import type { Pen, TextureBrush } from '../types';

export interface PenSettings {
  basicColor: string;
  basicWidth: number;
  colors: string[]; // colors_1
  color: string | null; // color_1
  colorWidth: number;
  texture: TextureBrush | null; // texture_1
  textureWidth: number;
}

interface Props {
  pen: Pen;
  setPen: (p: Pen) => void;
  s: PenSettings;
  set: (patch: Partial<PenSettings>) => void;
  regionsCount: number;
  clearRegions: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  clear: () => void;
}

const PENS: { id: Pen; label: string; title: string }[] = [
  { id: 'move', label: '✥ Move', title: 'Move, resize and layer objects on the canvas' },
  { id: 'object', label: '✂ Object', title: 'Circle an object in a source image to transfer it' },
  { id: 'color', label: '🎨 Color', title: 'Extract a palette from a source area and paint with it' },
  { id: 'texture', label: '▦ Texture', title: 'Load a texture from a source area into the brush' },
  { id: 'basic', label: '✎ Pen', title: 'Ordinary pen strokes' },
  { id: 'area', label: '◌ Area', title: 'Circle canvas areas to regenerate locally' },
];

export function PenPanel(p: Props) {
  const { pen, s, set } = p;
  return (
    <div className="pen-panel">
      <div className="pen-row">
        {PENS.map((x) => (
          <button key={x.id} title={x.title} className={pen === x.id ? 'on' : ''} onClick={() => p.setPen(x.id)}>
            {x.label}
          </button>
        ))}
        <span className="spacer" />
        <button onClick={p.undo} disabled={!p.canUndo} title="Undo">↶</button>
        <button onClick={p.redo} disabled={!p.canRedo} title="Redo">↷</button>
        <button onClick={p.clear} title="Clear canvas">Clear</button>
      </div>
      <div className="pen-options">
        {(pen === 'move' || pen === 'object') && (
          <span>
            {pen === 'object' ? 'Circle an object in the source image on the left. ' : ''}
            Drag objects to move them, drag the corner handle to resize, Delete to remove.
          </span>
        )}
        {pen === 'color' && (
          <>
            {s.colors.length === 0 ? (
              <span>Circle an area of a source image to extract six colours.</span>
            ) : (
              <span className="palette">
                {s.colors.map((c, i) => (
                  <button
                    key={i}
                    className={`swatch ${s.color === c ? 'on' : ''}`}
                    style={{ background: c }}
                    title={c}
                    onClick={() => set({ color: c })}
                  />
                ))}
                {!s.color && <em>pick a colour to paint</em>}
              </span>
            )}
            <label>
              Brush <input type="range" min={4} max={120} value={s.colorWidth} onChange={(e) => set({ colorWidth: +e.target.value })} />
            </label>
          </>
        )}
        {pen === 'texture' && (
          <>
            {s.texture ? (
              <img className="texture-preview" src={s.texture.src} alt="texture" />
            ) : (
              <span>Drag over a textured area of a source image.</span>
            )}
            {s.texture && (
              <>
                <label>
                  Size <input type="range" min={8} max={160} value={s.texture.size} onChange={(e) => set({ texture: { ...s.texture!, size: +e.target.value } })} />
                </label>
                <label>
                  Gap <input type="range" min={0} max={80} value={s.texture.gap} onChange={(e) => set({ texture: { ...s.texture!, gap: +e.target.value } })} />
                </label>
              </>
            )}
            <label>
              Brush <input type="range" min={8} max={200} value={s.textureWidth} onChange={(e) => set({ textureWidth: +e.target.value })} />
            </label>
          </>
        )}
        {pen === 'basic' && (
          <>
            <input type="color" value={s.basicColor} onChange={(e) => set({ basicColor: e.target.value })} />
            <label>
              Thickness <input type="range" min={1} max={60} value={s.basicWidth} onChange={(e) => set({ basicWidth: +e.target.value })} />
            </label>
          </>
        )}
        {pen === 'area' && (
          <>
            <span>Circle one or more canvas regions to regenerate. {p.regionsCount} selected.</span>
            <button onClick={p.clearRegions} disabled={!p.regionsCount}>Clear areas</button>
          </>
        )}
      </div>
    </div>
  );
}
